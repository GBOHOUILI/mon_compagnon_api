import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Plan } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreatePlanDto } from './dto/plan.dto.js';
import { PlansRepository } from './plans.repository.js';

@Injectable()
export class PlansService {
  constructor(
    private readonly plans: PlansRepository,
    private readonly audit: AuditService,
  ) {}

  list(): Promise<Plan[]> {
    return this.plans.listActive();
  }

  listAll(): Promise<Plan[]> {
    return this.plans.listAll();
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

  async setActive(id: string, active: boolean): Promise<Plan> {
    const plan = await this.plans.setActive(id, active);
    if (!plan) throw new NotFoundException('Plan not found');
    return plan;
  }
}
