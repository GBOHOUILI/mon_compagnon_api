import { createHash, randomInt } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../core/config/env.js';
import { Prisma, type ReferralCode } from '../../generated/prisma/client.js';
import type {
  CreateCampaignCodeDto,
  CreateProgramDto,
} from './dto/referral.dto.js';
import { ReferralsRepository } from './referrals.repository.js';

/** First name letters (6 max, at least 2) followed by random digits. */
export function personalCode(
  firstName: string,
  random: () => number,
  digits = 2,
): string {
  const letters = firstName
    .normalize('NFD')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, 6)
    .padEnd(2, 'X');
  const n = Math.floor(random() * 10 ** digits);
  return `${letters}${String(n).padStart(digits, '0')}`;
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);

  constructor(
    private readonly referrals: ReferralsRepository,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** The account's personal code, created on first use. */
  async ensureCode(userId: string, firstName: string): Promise<ReferralCode> {
    const existing = await this.referrals.codeOf(userId);
    if (existing) return existing;
    // Common first names exhaust two digits: every third collision adds one.
    for (let attempt = 0; attempt < 12; attempt++) {
      const code = personalCode(
        firstName,
        () => randomInt(1_000_000) / 1_000_000,
        2 + Math.floor(attempt / 3),
      );
      try {
        return await this.referrals.createCode({
          code,
          kind: 'PERSONAL',
          ownerId: userId,
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        const mine = await this.referrals.codeOf(userId);
        if (mine) return mine;
      }
    }
    throw new ConflictException('Could not create a referral code');
  }

  /**
   * Links a new account to whoever brought it. Unknown or inactive codes,
   * the person's own code and a second sponsor are silently ignored: a
   * referral must never block a sign-up.
   */
  async attach(
    referredId: string,
    rawCode: string,
    ip?: string,
  ): Promise<void> {
    const code = await this.referrals.activeCode(rawCode.trim().toUpperCase());
    if (!code || code.ownerId === referredId) return;
    await this.referrals.attach({
      codeId: code.id,
      referrerId: code.ownerId,
      referredId,
      ipHash: ip ? createHash('sha256').update(ip).digest('hex') : null,
    });
  }

  /** Public check of a promo code before sign-up; an unknown code is no error. */
  async check(rawCode: string) {
    const code = await this.referrals.activeCode(rawCode.trim().toUpperCase());
    const terms = code ? await this.referrals.promoTerms() : null;
    return {
      valid: code !== null,
      discountPercent: terms?.referredDiscountPercent ?? 0,
      discountXof: terms?.referredDiscountXof ?? 0,
    };
  }

  /** Never throws: used right after a sign-up. */
  async attachQuietly(
    referredId: string,
    code: string | undefined,
    ip?: string,
  ) {
    if (!code) return;
    try {
      await this.attach(referredId, code, ip);
    } catch (e) {
      this.logger.warn(`Referral not attached: ${(e as Error).message}`);
    }
  }

  async mine(userId: string, firstName: string) {
    const code = await this.ensureCode(userId, firstName);
    const [rows, commissions] = await Promise.all([
      this.referrals.referralsOf(userId),
      this.referrals.commissionTotals(userId),
    ]);
    return {
      code: code.code,
      link: `${this.config.get('FRONT_ORIGIN', { infer: true })}/?ref=${code.code}`,
      referrals: rows.map((r) => ({
        firstName: r.referred.firstName,
        lastInitial: `${r.referred.lastName.charAt(0).toUpperCase()}.`,
        role: r.referred.role,
        status: r.status,
        createdAt: r.createdAt,
        reward: r.rewards[0] ?? null,
      })),
      commissions: {
        heldXof: commissions.get('HELD') ?? 0,
        availableXof: commissions.get('AVAILABLE') ?? 0,
        paidXof: commissions.get('PAID') ?? 0,
      },
    };
  }

  async createCampaign(dto: CreateCampaignCodeDto, actorId: string) {
    try {
      return await this.referrals.createCode({
        code: dto.code,
        label: dto.label,
        kind: 'CAMPAIGN',
        createdBy: actorId,
      });
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('Code already used');
      throw e;
    }
  }

  async campaigns() {
    return (await this.referrals.campaignCodes()).map(({ _count, ...c }) => ({
      ...c,
      referrals: _count.referrals,
    }));
  }

  async setCampaignActive(id: string, active: boolean) {
    const code = await this.referrals.setCodeActive(id, active);
    if (!code) throw new NotFoundException('Code not found');
    return code;
  }

  async createProgram(dto: CreateProgramDto) {
    try {
      return await this.referrals.createProgram(dto);
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException('Program code already used');
      throw e;
    }
  }

  programs() {
    return this.referrals.programs();
  }

  async setProgramActive(id: string, active: boolean) {
    const program = await this.referrals.setProgramActive(id, active);
    if (!program) throw new NotFoundException('Program not found');
    return program;
  }
}
