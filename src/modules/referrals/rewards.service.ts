import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../core/common/clock.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import type {
  Payout,
  Prisma,
  ReferralReward,
  RewardStatus,
} from '../../generated/prisma/client.js';
import { LedgerService } from '../ledger/ledger.service.js';
import type { AccountRef } from '../ledger/ledger.types.js';
import { SettingsService } from '../settings/settings.service.js';
import { beninMonthStart } from '../../core/common/benin-time.js';
import { AuditService } from '../audit/audit.service.js';
import {
  type ReferralWithTerms,
  RewardsRepository,
} from './rewards.repository.js';

const DAY_MS = 86_400_000;

/** Families and seniors can only be paid in pot credit (no e-money). */
const kindFor = (referral: ReferralWithTerms) =>
  referral.referrer?.role === 'FAMILY' || referral.referrer?.role === 'SENIOR'
    ? ('CREDIT' as const)
    : ('CASH' as const);

const welcomeAmount = (
  program: { referredDiscountXof: number; referredDiscountPercent: number },
  planPriceXof: number,
) =>
  program.referredDiscountXof +
  Math.floor((planPriceXof * program.referredDiscountPercent) / 100);

type Outcome =
  | 'qualified'
  | 'Same circle'
  | 'Same payout number'
  | 'Monthly cap reached'
  | null;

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
    private readonly ledger: LedgerService,
    private readonly settings: SettingsService,
    private readonly cipher: FieldCipher,
    @Inject(CLOCK) private readonly now: Clock,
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
    // Programs written with a retired rule stay pending.
    if (referral.program!.qualifyRule !== 'FIRST_PAYMENT') return false;
    const circle = await this.rewards.circleOf(referral.referredId);
    return circle
      ? this.rewards.firstPaidSince(circle.id, referral.createdAt)
      : false;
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
        // Paid on the phone of the family they "brought": the same person.
        if (await this.paidOn(referrerId, referral.referred.phone)) {
          await this.rewards.rejectIn(tx, referral.id, 'Same payout number');
          return 'Same payout number';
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
          kind: kindFor(referral),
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
        referral.createdAt,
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
            kind: kindFor(referral),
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

  /**
   * A held reward whose hold is over becomes money: pot credit for a family,
   * debt for a companion or an affiliate. Above the auto-approval threshold
   * it waits for marketing.
   */
  private async release(now: Date): Promise<void> {
    const autoMax = await this.settings.get('rewardAutoApproveMaxXof');
    for (const due of await this.rewards.due(now)) {
      if (due.amountXof > autoMax && !due.approvedBy) continue;
      try {
        const destination = await this.destination(due);
        if (!destination) continue;
        await this.rewards.transaction(async (tx) => {
          const reward = await this.rewards.lockRewardIn(tx, due.id);
          if (reward.status !== 'HELD') return;
          const ledgerTransactionId = await this.postIn(
            tx,
            reward,
            destination,
          );
          await this.rewards.updateIn(tx, reward.id, {
            status: reward.kind === 'CREDIT' ? 'PAID' : 'AVAILABLE',
            ledgerTransactionId,
          });
          await this.rewards.rewardedIn(tx, reward.referralId);
        });
      } catch (e) {
        this.logger.error(
          `reward ${due.id} not released: ${(e as Error).message}`,
        );
      }
    }
  }

  private async paidOn(userId: string, phone: string): Promise<boolean> {
    const numbers = (await this.rewards.payoutNumbers([userId])).get(userId);
    return (numbers ?? []).some((n) => this.cipher.decrypt(n) === phone);
  }

  /** Null while the beneficiary has nowhere to receive it: the reward waits. */
  private async destination(
    reward: ReferralReward,
  ): Promise<AccountRef | null> {
    if (reward.kind === 'CREDIT') {
      const circleId = await this.rewards.creditCircle(reward.beneficiaryId);
      return circleId ? { type: 'CIRCLE_POT', ownerId: circleId } : null;
    }
    const user = await this.rewards.beneficiary(reward.beneficiaryId);
    if (user?.role === 'AFFILIATE')
      return { type: 'AFFILIATE_PAYABLE', ownerId: reward.beneficiaryId };
    return user?.companionProfile
      ? { type: 'COMPANION_PAYABLE', ownerId: user.companionProfile.id }
      : null;
  }

  private postIn(
    tx: Prisma.TransactionClient,
    reward: { id: string; amountXof: number },
    destination: AccountRef,
  ): Promise<string> {
    return this.ledger.postIn(tx, {
      kind: 'REFERRAL_REWARD',
      referenceId: reward.id,
      entries: [
        { account: destination, amountXof: reward.amountXof },
        {
          account: { type: 'MARKETING_EXPENSE' },
          amountXof: -reward.amountXof,
        },
      ],
    });
  }

  /** Payout hook: released cash rewards are paid by the payee's next payout. */
  attachToPayoutIn(tx: Prisma.TransactionClient, payout: Payout) {
    return this.rewards.attachToPayoutIn(tx, payout.payeeId, payout.id);
  }

  /** Payout hook: the transfer was made, its rewards are paid. */
  paidWithPayoutIn(tx: Prisma.TransactionClient, payout: Payout) {
    return this.rewards.paidWithPayoutIn(tx, payout.id);
  }

  /**
   * Welcome discount of a referred client, credited to the circle's pot the
   * first time a plan is chosen for it. Once per referral, without hold.
   */
  async grantWelcome(circleId: string, planPriceXof: number): Promise<void> {
    const referral = await this.rewards.welcomeTerms(circleId);
    if (!referral?.program) return;
    const { program } = referral;
    const amountXof = welcomeAmount(program, planPriceXof);
    if (amountXof <= 0) return;
    await this.rewards.transaction(async (tx) => {
      const id = randomUUID();
      const created = await this.rewards.createWelcomeIn(tx, {
        id,
        referralId: referral.id,
        programId: program.id,
        type: 'WELCOME',
        sourceId: referral.id,
        beneficiaryId: referral.referredId,
        kind: 'CREDIT',
        amountXof,
        status: 'PAID',
        availableAt: this.now(),
      });
      if (!created) return;
      const ledgerTransactionId = await this.postIn(
        tx,
        { id, amountXof },
        { type: 'CIRCLE_POT', ownerId: circleId },
      );
      await this.rewards.updateIn(tx, id, { ledgerTransactionId });
    });
  }

  /**
   * Another plan chosen before the first month was paid: the discount
   * follows the plan that will be paid, or picking the dearest plan first
   * would buy the cheapest one at a bigger discount.
   */
  async adjustWelcome(circleId: string, planPriceXof: number): Promise<void> {
    const referral = await this.rewards.welcomeTerms(circleId);
    if (!referral?.program) return;
    const amountXof = welcomeAmount(referral.program, planPriceXof);
    const granted = await this.rewards.welcomeOf(referral.id);
    if (!granted || amountXof <= 0) return;
    const pot: AccountRef = { type: 'CIRCLE_POT', ownerId: circleId };
    await this.rewards.transaction(async (tx) => {
      await this.ledger.lockPotIn(tx, circleId);
      const reward = await this.rewards.lockRewardIn(tx, granted.id);
      const delta = amountXof - reward.amountXof;
      // The holder's discount may have gone to another of their circles.
      if (
        delta === 0 ||
        !(await this.ledger.touchedIn(tx, 'REFERRAL_REWARD', reward.id, pot))
      )
        return;
      await this.ledger.postIn(tx, {
        kind: 'WELCOME_ADJUSTED',
        referenceId: randomUUID(),
        entries: [
          { account: pot, amountXof: delta },
          { account: { type: 'MARKETING_EXPENSE' }, amountXof: -delta },
        ],
      });
      await this.rewards.updateIn(tx, reward.id, { amountXof });
    });
  }

  async list(status?: RewardStatus) {
    const rows = await this.rewards.list(status);
    const people = new Map(
      (await this.rewards.people(rows.map((r) => r.beneficiaryId))).map((u) => [
        u.id,
        u,
      ]),
    );
    const numbers = await this.rewards.payoutNumbers(
      rows.map((r) => r.beneficiaryId),
    );
    return rows.map((r) => {
      const who = people.get(r.beneficiaryId);
      const { referred, referrer, createdAt: referredAt } = r.referral;
      // Hints for whoever approves: neither proves a self-referral.
      const signals = [
        (numbers.get(r.beneficiaryId) ?? []).some(
          (n) => this.cipher.decrypt(n) === referred.phone,
        ) && 'SAME_PAYOUT_NUMBER',
        r.type !== 'WELCOME' &&
          referrer &&
          referredAt.getTime() - referrer.createdAt.getTime() < DAY_MS &&
          'NEW_SPONSOR',
      ].filter((s) => typeof s === 'string');
      return {
        id: r.id,
        type: r.type,
        kind: r.kind,
        amountXof: r.amountXof,
        status: r.status,
        availableAt: r.availableAt,
        approved: r.approvedBy !== null,
        cancelReason: r.cancelReason,
        createdAt: r.createdAt,
        beneficiary: {
          firstName: who?.firstName ?? '',
          lastName: who?.lastName ?? '',
          role: who?.role ?? null,
        },
        referred: {
          id: referred.id,
          firstName: referred.firstName,
          lastName: referred.lastName,
        },
        signals,
        program: r.program,
      };
    });
  }

  async approve(id: string, adminId: string): Promise<void> {
    await this.require(id);
    if (!(await this.rewards.approveHeld(id, adminId)))
      throw new ConflictException('Reward is not held');
    await this.audit.record({
      actorId: adminId,
      action: 'reward.approved',
      entity: 'ReferralReward',
      entityId: id,
    });
    // Approved after its hold: no reason to wait for the next tick.
    await this.release(this.now());
  }

  async cancel(id: string, reason: string, adminId: string): Promise<void> {
    await this.require(id);
    if (!(await this.rewards.cancelHeld(id, reason)))
      throw new ConflictException('Reward can no longer be cancelled');
    await this.audit.record({
      actorId: adminId,
      action: 'reward.cancelled',
      entity: 'ReferralReward',
      entityId: id,
      metadata: { reason },
    });
  }

  private async require(id: string) {
    const reward = await this.rewards.find(id);
    if (!reward) throw new NotFoundException('Reward not found');
    return reward;
  }
}
