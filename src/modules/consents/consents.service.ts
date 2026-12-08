import { BadRequestException, Injectable } from '@nestjs/common';
import type { ConsentType } from '../../generated/prisma/client.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { ConsentsRepository } from './consents.repository.js';

/** Consents a circle can give for its senior in this lot. */
export const SENIOR_CONSENTS: ConsentType[] = ['WELLBEING', 'PHOTOS'];

type RevokedListener = (seniorId: string, type: ConsentType) => Promise<void>;

@Injectable()
export class ConsentsService {
  private readonly revoked: RevokedListener[] = [];

  constructor(
    private readonly consents: ConsentsRepository,
    private readonly access: CircleAccess,
  ) {}

  async isActive(subjectId: string, type: ConsentType): Promise<boolean> {
    return (await this.consents.active(subjectId, type)).length > 0;
  }

  async list(seniorId: string, userId: string) {
    await this.access.require(seniorId, userId);
    return (await this.consents.active(seniorId)).map(
      ({ type, grantedBy, grantedAt }) => ({ type, grantedBy, grantedAt }),
    );
  }

  async grant(seniorId: string, userId: string, type: string) {
    const t = await this.checked(seniorId, userId, type);
    await this.consents.grant(seniorId, t, userId);
  }

  async revoke(seniorId: string, userId: string, type: string) {
    const t = await this.checked(seniorId, userId, type);
    await this.consents.revoke(seniorId, t, new Date());
    for (const listener of this.revoked) await listener(seniorId, t);
  }

  /** What a withdrawal must undo elsewhere (photos already taken, …). */
  onRevoked(listener: RevokedListener): void {
    this.revoked.push(listener);
  }

  /** The holder or the senior's own account decides. */
  private async checked(seniorId: string, userId: string, type: string) {
    await this.access.require(seniorId, userId, {
      roles: ['HOLDER', 'SENIOR'],
    });
    if (!SENIOR_CONSENTS.includes(type as ConsentType))
      throw new BadRequestException('Unknown consent type');
    return type as ConsentType;
  }
}
