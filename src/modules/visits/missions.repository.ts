import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { LedgerService } from '../ledger/ledger.service.js';
import type {
  AlertRule,
  Prisma,
  Visit,
  VisitStatus,
} from '../../generated/prisma/client.js';

const seniorForCompanion = {
  senior: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      city: true,
      district: true,
      addressEnc: true,
      photoUpdatedAt: true,
    },
  },
} satisfies Prisma.VisitInclude;

export type Mission = Prisma.VisitGetPayload<{
  include: typeof seniorForCompanion;
}>;

@Injectable()
export class MissionsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
  ) {}

  list(
    companionId: string,
    range: { from?: Date; to?: Date },
  ): Promise<Mission[]> {
    return this.prisma.visit.findMany({
      where: { companionId, scheduledStart: { gte: range.from, lt: range.to } },
      include: seniorForCompanion,
      orderBy: { scheduledStart: 'asc' },
    });
  }

  find(id: string, companionId: string): Promise<Visit | null> {
    return this.prisma.visit.findFirst({ where: { id, companionId } });
  }

  /** Moves the visit only if it is still in `from`; null otherwise. */
  async transition(
    id: string,
    from: VisitStatus,
    data: Prisma.VisitUncheckedUpdateManyInput,
  ): Promise<Visit | null> {
    const { count } = await this.prisma.visit.updateMany({
      where: { id, status: from },
      data,
    });
    return count ? this.prisma.visit.findUnique({ where: { id } }) : null;
  }

  /**
   * Cancels the visit and gives back what it used, together: its credit, or
   * for an extra visit the money the pot paid.
   */
  async cancel(
    id: string,
    from: VisitStatus[],
    data: Prisma.VisitUncheckedUpdateManyInput,
  ): Promise<Visit | null> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.visit.updateMany({
        where: { id, status: { in: from } },
        data: { ...data, status: 'CANCELLED' },
      });
      if (!count) return null;
      await tx.visitCredit.updateMany({
        where: { usedByVisitId: id },
        data: { usedByVisitId: null },
      });
      const visit = await tx.visit.findUniqueOrThrow({ where: { id } });
      if (visit.kind === 'EXTRA')
        await this.ledger.reverseIn(
          tx,
          'EXTRA_VISIT',
          id,
          'EXTRA_VISIT_REFUND',
        );
      return visit;
    });
  }

  /**
   * IN_PROGRESS → DONE with its report, check and alerts, all or nothing.
   * Null when the visit was no longer in progress.
   */
  async complete(input: {
    visitId: string;
    seniorId: string;
    checkOutAt: Date;
    reportEnc: Uint8Array<ArrayBuffer>;
    check: Omit<
      Prisma.WellbeingCheckUncheckedCreateInput,
      'visitId' | 'seniorId'
    > | null;
    alerts: { rule: AlertRule; indicator: string | null }[];
  }): Promise<Visit | null> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.visit.updateMany({
        where: { id: input.visitId, status: 'IN_PROGRESS' },
        data: { status: 'DONE', checkOutAt: input.checkOutAt },
      });
      if (!count) return null;
      await tx.visitReport.create({
        data: { visitId: input.visitId, textEnc: input.reportEnc },
      });
      if (input.check) {
        const check = await tx.wellbeingCheck.create({
          data: {
            ...input.check,
            visitId: input.visitId,
            seniorId: input.seniorId,
          },
        });
        if (input.alerts.length)
          await tx.wellbeingAlert.createMany({
            data: input.alerts.map((a) => ({
              ...a,
              seniorId: input.seniorId,
              checkId: check.id,
            })),
          });
      }
      const visit = await tx.visit.findUniqueOrThrow({
        where: { id: input.visitId },
        include: {
          subscription: {
            select: { plan: { select: { companionFeeXof: true } } },
          },
        },
      });
      // The debt is born with the visit's end: both or neither.
      const feeXof = visit.subscription?.plan.companionFeeXof ?? 0;
      if (feeXof > 0)
        await this.ledger.postIn(tx, {
          kind: 'VISIT_EARNED',
          referenceId: visit.id,
          entries: [
            { account: { type: 'PLATFORM_REVENUE' }, amountXof: -feeXof },
            {
              account: {
                type: 'COMPANION_PAYABLE',
                ownerId: visit.companionId,
              },
              amountXof: feeXof,
            },
          ],
        });
      const { subscription: _plan, ...done } = visit;
      return done;
    });
  }

  report(visitId: string) {
    return this.prisma.visitReport.findUnique({ where: { visitId } });
  }
}
