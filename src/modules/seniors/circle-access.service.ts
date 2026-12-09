import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CircleRole } from '../../generated/prisma/client.js';
import { type Membership, SeniorsRepository } from './seniors.repository.js';

/** The only place that decides who may see or change a senior. */
@Injectable()
export class CircleAccess {
  constructor(private readonly seniors: SeniorsRepository) {}

  membership(seniorId: string, userId: string): Promise<Membership | null> {
    return this.seniors.membership(seniorId, userId);
  }

  /**
   * Outsiders get the same 404 as an unknown id, so ids never reveal that a
   * senior exists. Members lacking the role get 403.
   */
  async require(
    seniorId: string,
    userId: string,
    opts: { holder?: boolean; roles?: CircleRole[] } = {},
  ): Promise<Membership> {
    const membership = await this.seniors.membership(seniorId, userId);
    if (!membership) throw new NotFoundException('Senior not found');
    if (opts.holder && !membership.holder)
      throw new ForbiddenException('Only the holder can do this');
    // A senior who signed up alone holds their circle: what is open to the
    // holder is open to them, whatever their role in it.
    const asHolder = membership.holder && opts.roles?.includes('HOLDER');
    if (opts.roles && !asHolder && !opts.roles.includes(membership.role))
      throw new ForbiddenException('Not allowed for your role in this circle');
    return membership;
  }
}
