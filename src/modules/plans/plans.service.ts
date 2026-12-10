import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Plan } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreatePlanDto, UpdatePlanDto } from './dto/plan.dto.js';
import { PlansRepository } from './plans.repository.js';

const CHOSEN = 'Plan already chosen by a subscription';

@Injectable()
export class PlansService {
  constructor(
    private readonly plans: PlansRepository,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.plans.listActive();
  }

  /** `chosen`: a subscription uses it, so its terms are frozen. */
  async listAll(): Promise<(Plan & { chosen: boolean })[]> {
    const plans = await this.plans.listAllWithUse();
    return plans.map(({ _count, ...plan }) => ({
      ...plan,
      chosen: _count.subscriptions > 0,
    }));
  }

  async create(dto: CreatePlanDto, actorId: string): Promise<Plan> {
    try {
      const plan = await this.plans.create(dto);
      await this.audit.record({
        actorId,
        action: 'plan.created',
        entity: 'plan',
        entityId: plan.id,
        metadata: { code: plan.code, priceXof: plan.priceXof },
      });
      return plan;
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException('Plan code already used');
      throw e;
    }
  }

  async update(
    id: string,
    { active, ...terms }: UpdatePlanDto,
    actorId: string,
  ): Promise<Plan> {
    const plan = await this.plans.findWithUse(id);
    if (!plan) throw new NotFoundException('Plan not found');
    const changesTerms = Object.values(terms).some((v) => v !== undefined);
    if (changesTerms && plan._count.subscriptions > 0)
      throw new ConflictException(CHOSEN);
    const updated = await this.plans.update(id, { ...terms, active });
    if (changesTerms)
      await this.audit.record({
        actorId,
        action: 'plan.updated',
        entity: 'plan',
        entityId: id,
        metadata: { code: plan.code, ...terms },
      });
    return updated;
  }

  async remove(id: string, actorId: string): Promise<void> {
    const plan = await this.plans.findWithUse(id);
    if (!plan) throw new NotFoundException('Plan not found');
    if (plan._count.subscriptions > 0) throw new ConflictException(CHOSEN);
    try {
      await this.plans.delete(id);
    } catch (e) {
      // A subscription created in between: the foreign key refuses.
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        (e.code === 'P2003' || e.code === 'P2014')
      )
        throw new ConflictException(CHOSEN);
      throw e;
    }
    await this.audit.record({
      actorId,
      action: 'plan.deleted',
      entity: 'plan',
      entityId: id,
      metadata: { code: plan.code },
    });
  }
}
