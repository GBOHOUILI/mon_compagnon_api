import { Injectable, Logger } from '@nestjs/common';
import { beninMonthStart } from '../../core/common/benin-time.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type ReferralWithTerms,
  RewardsRepository,
} from './rewards.repository.js';

const DAY_MS = 86_400_000;

type Outcome = 'qualified' | 'Same circle' | 'Monthly cap reached' | null;

/**
 * Turns referrals into rewards. Everything runs from a scheduled tick, never
 * in the path of a payment or a visit, and every step can be replayed.
 */
@Injectable()
export class RewardsService {
  private readonly logger = new Logger('Rewards');

  constructor(
    private readonly rewards: RewardsRepository,
    private readonly audit: AuditService,
  ) {}

  async tick(now: Date): Promise<void> {
    await this.qualify(now);
    await this.commissions();
    await this.release(now);
  }

  private async qualify(now: Date): Promise<void> {
    for (const referral of await this.rewards.pending()) {
      try {
        if (!(await this.ruleMet(referral))) continue;
        const outcome = await this.decide(referral, now);
        if (!outcome) continue;
        await this.audit.record({
          actorId: null,
          action:
            outcome === 'qualified'
              ? 'referral.qualified'
              : 'referral.rejected',
          entity: 'Referral',
          entityId: referral.id,
          metadata: outcome === 'qualified' ? undefined : { reason: outcome },
        });
      } catch (e) {
        // One broken referral must not hold back the others.
        this.logger.error(
          `referral ${referral.id} not evaluated: ${(e as Error).message}`,
        );
      }
    }
  }

  private async ruleMet(referral: ReferralWithTerms): Promise<boolean> {
    const program = referral.program!;
    if (program.qualifyRule === 'COMPANION_VISITS')
      return (
        (await this.rewards.companionVisits(referral.referredId)) >=
        program.qualifyCount
      );
    const circle = await this.rewards.circleOf(referral.referredId);
    return circle ? this.rewards.paidAndVisited(circle) : false;
  }

  /** Null when another run already settled this referral. */
  private decide(referral: ReferralWithTerms, now: Date): Promise<Outcome> {
    const program = referral.program!;
    const { referrerId } = referral;
    return this.rewards.transaction(async (tx) => {
      // The sponsor's lock first: the monthly cap counts across their referrals.
      if (referrerId) await this.rewards.lockReferralIn(tx, referrerId);
      await this.rewards.lockReferralIn(tx, referral.id);
      const { status } = await this.rewards.statusIn(tx, referral.id);
      if (status !== 'PENDING') return null;
      if (referrerId) {
        if (await this.rewards.shareCircle(referrerId, referral.referredId)) {
          await this.rewards.rejectIn(tx, referral.id, 'Same circle');
          return 'Same circle';
        }
        // A cap of 0 means no cap.
        const cap = program.monthlyCapPerReferrer;
        const used = await this.rewards.qualifiedSince(
          referrerId,
          beninMonthStart(now),
        );
        if (cap > 0 && used >= cap) {
          await this.rewards.rejectIn(tx, referral.id, 'Monthly cap reached');
          return 'Monthly cap reached';
        }
      }
      await this.rewards.qualifyIn(tx, referral.id, now);
      const fixed = !(program.commissionPercent ?? 0);
      if (referrerId && fixed && program.referrerRewardXof > 0)
        await this.rewards.createIn(tx, {
          referralId: referral.id,
          programId: program.id,
          type: 'REFERRER',
          sourceId: referral.id,
          beneficiaryId: referrerId,
          // Families and seniors can only be paid in pot credit (no e-money).
          kind:
            referral.referrer?.role === 'FAMILY' ||
            referral.referrer?.role === 'SENIOR'
              ? 'CREDIT'
              : 'CASH',
          amountXof: program.referrerRewardXof,
          availableAt: new Date(now.getTime() + program.holdDays * DAY_MS),
        });
      return 'qualified';
    });
  }

  private async commissions(): Promise<void> {
    for (const referral of await this.rewards.earningCommission()) {
      const program = referral.program!;
      const circle = await this.rewards.circleOf(referral.referredId);
      if (!circle) continue;
      const cycles = await this.rewards.firstCycles(
        circle.id,
        program.commissionMonths ?? 1,
      );
      await this.rewards.createMissing(
        cycles
          .filter((c) => c.status === 'PAID' && c.settledAt)
          .map((c) => ({
            referralId: referral.id,
            programId: program.id,
            type: 'COMMISSION' as const,
            sourceId: c.id,
            beneficiaryId: referral.referrerId!,
            kind: 'CASH' as const,
            amountXof: Math.floor(
              (c.amountDueXof * (program.commissionPercent ?? 0)) / 100,
            ),
            availableAt: new Date(
              c.settledAt!.getTime() + program.holdDays * DAY_MS,
            ),
          }))
          .filter((r) => r.amountXof > 0),
      );
    }
  }

  // Filled in with the ledger postings (task 5).
  private async release(_now: Date): Promise<void> {}
}
