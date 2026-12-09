import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import type { AuthUser } from '../../../core/common/auth/current-user.decorator.js';
import type { Env } from '../../../core/config/env.js';
import type { EmailCategory } from '../../../generated/prisma/client.js';
import { AuditService } from '../../audit/audit.service.js';
import { normalizeEmail } from '../../users/users.service.js';
import { EmailRepository } from './email.repository.js';
import { MAIL_SENDER, type MailSender } from './mail.sender.js';
import { verificationMail } from './mail.templates.js';
import { UnsubscribeToken } from './unsubscribe.token.js';

const LINK_TTL_MS = 24 * 3_600_000;
const hash = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class EmailService {
  constructor(
    private readonly repo: EmailRepository,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly unsubscribeToken: UnsubscribeToken,
    @Inject(MAIL_SENDER) private readonly mailer: MailSender,
  ) {}

  async change(user: AuthUser, raw: string): Promise<void> {
    // A team address is the login: only the super admin changes it.
    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN')
      throw new ForbiddenException(
        'Team addresses are managed by the super admin',
      );
    const email = normalizeEmail(raw);
    if (await this.repo.takenByOther(email, user.id))
      throw new ConflictException('Email already registered');
    const me = await this.repo.user(user.id);
    if (me.email === email && me.emailVerifiedAt) return;
    const token = randomBytes(32).toString('base64url');
    await this.repo.setEmail(user.id, email, this.link(token));
    await this.audit.record({
      actorId: user.id,
      action: 'user.email_changed',
      entity: 'user',
      entityId: user.id,
    });
    await this.sendLink(email, me.firstName, token);
  }

  async resend(userId: string): Promise<void> {
    const me = await this.repo.user(userId);
    if (!me.email || me.emailVerifiedAt)
      throw new ConflictException('No address to verify');
    const token = randomBytes(32).toString('base64url');
    await this.repo.newLink(userId, me.email, this.link(token));
    await this.sendLink(me.email, me.firstName, token);
  }

  async verify(token: string): Promise<void> {
    if (!(await this.repo.useLink(hash(token), new Date())))
      throw new BadRequestException('Invalid or expired link');
  }

  async preferences(userId: string) {
    const me = await this.repo.user(userId);
    return {
      email: me.email,
      verified: me.emailVerifiedAt !== null,
      muted: me.mutedEmail,
    };
  }

  setMuted(userId: string, muted: EmailCategory[]): Promise<void> {
    return this.repo.setMuted(userId, muted);
  }

  async unsubscribe(token: string): Promise<{ category: EmailCategory }> {
    const read = this.unsubscribeToken.read(token);
    if (!read) throw new BadRequestException('Invalid link');
    const me = await this.repo.user(read.userId).catch(() => null);
    if (!me) throw new BadRequestException('Invalid link');
    if (!me.mutedEmail.includes(read.category))
      await this.repo.setMuted(me.id, [...me.mutedEmail, read.category]);
    return { category: read.category };
  }

  private link(token: string) {
    return {
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + LINK_TTL_MS),
    };
  }

  private async sendLink(email: string, firstName: string, token: string) {
    const front = this.config.get('FRONT_ORIGIN', { infer: true });
    try {
      await this.mailer.send(
        verificationMail(
          email,
          firstName,
          `${front}/email/verifier?token=${token}`,
        ),
      );
    } catch {
      // The address is saved: "resend" tries again.
      throw new ServiceUnavailableException('Could not send the e-mail');
    }
  }
}
