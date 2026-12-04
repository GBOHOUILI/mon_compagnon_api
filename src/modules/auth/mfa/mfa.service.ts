import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../../../core/common/clock.js';
import { FieldCipher } from '../../../core/crypto/field-cipher.js';
import type { User } from '../../../generated/prisma/client.js';
import { UsersService } from '../../users/users.service.js';
import { generateTotpSecret, totpUri, verifyTotp } from './totp.js';

const INVALID = 'Invalid code';

@Injectable()
export class MfaService {
  constructor(
    private readonly users: UsersService,
    private readonly cipher: FieldCipher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async setup(userId: string): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.get(userId);
    if (user.totpEnabledAt) throw new ConflictException('MFA already enabled');
    const secret = generateTotpSecret();
    await this.users.setTotpSecret(user.id, this.cipher.encrypt(secret));
    return { secret, otpauthUri: totpUri(secret, user.email ?? user.phone) };
  }

  async enable(userId: string, code: string): Promise<User> {
    const user = await this.get(userId);
    if (user.totpEnabledAt) throw new ConflictException('MFA already enabled');
    if (!user.totpSecretEnc)
      throw new ConflictException('Call /auth/mfa/setup first');
    await this.check(user, code);
    return this.users.enableTotp(user.id, this.clock());
  }

  async verify(userId: string, code: string): Promise<User> {
    const user = await this.get(userId);
    if (user.status !== 'ACTIVE')
      throw new ForbiddenException('Account suspended');
    if (!user.totpEnabledAt) throw new UnauthorizedException(INVALID);
    await this.check(user, code);
    return user;
  }

  /** Per account, not per IP: a password thief spreading guesses over many addresses still gets 5. */
  private async check(user: User, code: string): Promise<void> {
    const now = this.clock();
    if (user.totpLockedUntil && user.totpLockedUntil > now)
      throw new HttpException(
        'Too many wrong codes, try again in 15 minutes',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const secret = this.cipher.decrypt(user.totpSecretEnc!);
    const step = verifyTotp(secret, code, now, user.totpLastStep);
    // recordTotpStep is atomic, so two requests with the same code cannot both pass.
    if (step === null || !(await this.users.recordTotpStep(user.id, step))) {
      await this.users.recordTotpFailure(user.id, now);
      throw new UnauthorizedException(INVALID);
    }
  }

  private async get(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }
}
