import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isEmail } from 'class-validator';
import { createHash, randomBytes } from 'node:crypto';
import { type Clock, CLOCK } from '../../core/common/clock.js';
import { normalizePhone } from '../../core/common/phone.js';
import type { Env } from '../../core/config/env.js';
import { Prisma, type Role } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { CircleAccess } from './circle-access.service.js';
import type {
  CreateInvitationDto,
  InvitationCreatedDto,
  InvitationPreviewDto,
  PendingInvitationDto,
} from './dto/create-invitation.dto.js';
import {
  InvitationClaimLost,
  InvitationsRepository,
  SeniorAlreadyLinked,
} from './invitations.repository.js';
import { SeniorsRepository } from './seniors.repository.js';

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Which account kind may accept which circle role.
const ACCOUNT_FOR = { MEMBER: 'FAMILY', SENIOR: 'SENIOR' } as const;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class InvitationsService {
  constructor(
    private readonly invitations: InvitationsRepository,
    private readonly seniors: SeniorsRepository,
    private readonly access: CircleAccess,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    @Inject(CLOCK) private readonly now: Clock,
  ) {}

  async create(
    seniorId: string,
    dto: CreateInvitationDto,
    userId: string,
  ): Promise<InvitationCreatedDto> {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    const contact = this.normalizeContact(dto.contact);
    const now = this.now();
    if (dto.role === 'SENIOR') {
      const senior = await this.seniors.findById(seniorId);
      if (senior?.userId)
        throw new ConflictException('The senior already has an account');
      if ((await this.invitations.countPendingSenior(circleId, now)) > 0)
        throw new ConflictException('A senior invitation is already pending');
    }
    const token = randomBytes(32).toString('base64url');
    const inv = await this.invitations.create({
      circleId,
      invitedBy: userId,
      role: dto.role,
      contact,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
    });
    await this.audit.record({
      actorId: userId,
      action: 'circle.invitation.create',
      entity: 'circle',
      entityId: circleId,
      metadata: { invitationId: inv.id, role: dto.role },
    });
    const front = this.config.get('FRONT_ORIGIN', { infer: true });
    return {
      id: inv.id,
      token,
      url: `${front}/invitation/${token}`,
      expiresAt: inv.expiresAt,
    };
  }

  async listPending(
    seniorId: string,
    userId: string,
  ): Promise<PendingInvitationDto[]> {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    const rows = await this.invitations.listPending(circleId, this.now());
    return rows.map(({ id, contact, role, expiresAt, createdAt }) => ({
      id,
      contact,
      role,
      expiresAt,
      createdAt,
    }));
  }

  async revoke(seniorId: string, invId: string, userId: string) {
    const { circleId } = await this.access.require(seniorId, userId, {
      holder: true,
    });
    if (!(await this.invitations.revoke(invId, circleId, this.now())))
      throw new NotFoundException('Invitation not found');
  }

  async preview(token: string): Promise<InvitationPreviewDto> {
    const inv = await this.open(token);
    return {
      seniorFirstName: inv.circle.senior.firstName,
      inviterFirstName:
        (await this.invitations.inviterFirstName(inv.invitedBy)) ?? '',
      role: inv.role,
      expiresAt: inv.expiresAt,
    };
  }

  async accept(
    token: string,
    user: { id: string; role: Role },
  ): Promise<{ seniorId: string; role: string }> {
    const inv = await this.open(token);
    const role = inv.role as keyof typeof ACCOUNT_FOR;
    if (ACCOUNT_FOR[role] !== user.role)
      throw new ForbiddenException(
        'This invitation is for another kind of account',
      );
    const seniorId = inv.circle.seniorId;
    if (await this.access.membership(seniorId, user.id))
      throw new ConflictException('Already a member of this circle');
    try {
      await this.invitations.accept(
        { id: inv.id, circleId: inv.circleId, role: inv.role, seniorId },
        user.id,
        this.now(),
      );
    } catch (e) {
      if (e instanceof InvitationClaimLost) throw this.gone();
      if (
        e instanceof SeniorAlreadyLinked ||
        (e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === 'P2002')
      )
        throw new ConflictException('This senior account is already linked');
      throw e;
    }
    await this.audit.record({
      actorId: user.id,
      action: 'circle.invitation.accept',
      entity: 'circle',
      entityId: inv.circleId,
      metadata: { invitationId: inv.id, role: inv.role },
    });
    return { seniorId, role: inv.role };
  }

  private async open(token: string) {
    const inv = await this.invitations.findByHash(hashToken(token));
    if (!inv || inv.circle.senior.deletedAt)
      throw new NotFoundException('Invitation not found');
    if (inv.acceptedAt || inv.revokedAt || inv.expiresAt <= this.now())
      throw this.gone();
    return inv;
  }

  private gone() {
    return new GoneException('Invitation no longer valid');
  }

  private normalizeContact(raw: string): string {
    const phone = normalizePhone(raw);
    if (phone) return phone;
    if (isEmail(raw)) return raw.trim().toLowerCase();
    throw new BadRequestException('contact must be a phone number or an email');
  }
}
