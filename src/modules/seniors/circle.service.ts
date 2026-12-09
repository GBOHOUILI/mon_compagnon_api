import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { CircleMember } from '../../generated/prisma/client.js';
import { CircleAccess } from './circle-access.service.js';
import { CircleRepository, type MemberWithUser } from './circle.repository.js';
import type {
  CircleResponseDto,
  MemberResponseDto,
} from './dto/member-response.dto.js';
import type { UpdateCircleDto } from './dto/update-circle.dto.js';
import type { UpdateMemberDto } from './dto/update-member.dto.js';

@Injectable()
export class CircleService {
  constructor(
    private readonly circles: CircleRepository,
    private readonly access: CircleAccess,
  ) {}

  async get(seniorId: string, userId: string): Promise<CircleResponseDto> {
    const { circleId } = await this.access.require(seniorId, userId);
    return this.view(circleId);
  }

  async update(
    seniorId: string,
    dto: UpdateCircleDto,
    userId: string,
  ): Promise<CircleResponseDto> {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    await this.circles.setShareMode(circleId, dto.shareMode);
    return this.view(circleId);
  }

  async updateMember(
    seniorId: string,
    targetId: string,
    dto: UpdateMemberDto,
    userId: string,
  ): Promise<MemberResponseDto> {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    const target = await this.target(circleId, targetId);
    return toMember(await this.circles.updateMember(target.id, dto));
  }

  /** The holder removes anyone else; a member can only remove themself. */
  async removeMember(
    seniorId: string,
    targetId: string,
    userId: string,
  ): Promise<void> {
    const me = await this.access.require(seniorId, userId);
    const target = await this.target(me.circleId, targetId);
    const { holderId } = await this.circles.findWithActiveMembers(me.circleId);
    if (target.userId === holderId)
      throw new ConflictException('The holder cannot leave the circle');
    if (!me.holder && targetId !== userId)
      throw new ForbiddenException('Only the holder can do this');
    await this.circles.markLeft(target, seniorId);
  }

  private async target(
    circleId: string,
    userId: string,
  ): Promise<CircleMember> {
    const member = await this.circles.findActiveMember(circleId, userId);
    if (!member) throw new NotFoundException('Member not found');
    return member;
  }

  private async view(circleId: string): Promise<CircleResponseDto> {
    const circle = await this.circles.findWithActiveMembers(circleId);
    return {
      shareMode: circle.shareMode,
      holderId: circle.holderId,
      members: circle.members.map(toMember),
    };
  }
}

function toMember(m: MemberWithUser): MemberResponseDto {
  return {
    userId: m.userId,
    firstName: m.user.firstName,
    lastName: m.user.lastName,
    phone: m.user.phone,
    role: m.role,
    fixedShareXof: m.fixedShareXof,
    canSeeWellbeing: m.canSeeWellbeing,
    joinedAt: m.joinedAt,
  };
}
