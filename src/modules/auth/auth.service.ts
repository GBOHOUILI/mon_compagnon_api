import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import type { User } from '../../generated/prisma/client.js';
import { ReferralsService } from '../referrals/referrals.service.js';
import { UsersService, normalizeEmail } from '../users/users.service.js';
import type { LoginDto } from './dto/login.dto.js';
import type { OtpLoginDto } from './dto/otp-login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { OtpService } from './otp/otp.service.js';
import { AccessTokenService } from './tokens/access-token.service.js';
import {
  type IssuedRefreshToken,
  RefreshTokenService,
} from './tokens/refresh-token.service.js';

export interface Session {
  user: User;
  accessToken: string;
  refreshToken: IssuedRefreshToken;
}

/** Password was right but the admin must still pass TOTP. */
export interface MfaChallenge {
  mfaRequired: true;
  userId: string;
  remember: boolean;
}

const isAdmin = (user: Pick<User, 'role'>) =>
  user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';

const INVALID = 'Invalid email or password';
const INVALID_CODE = 'Invalid or expired code';
// Verified when the email is unknown, so both paths cost the same time.
const DUMMY_HASH = argon2.hash('timing-equaliser', { type: argon2.argon2id });

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly otp: OtpService,
    private readonly referrals: ReferralsService,
  ) {}

  /** The code proves the phone before anything else, so a 409 never tells a stranger which numbers exist. */
  async register(
    dto: RegisterDto,
    userAgent?: string,
    ip?: string,
  ): Promise<Session> {
    const { password, code, referralCode, ...profile } = dto;
    // An e-mail code proves the address it went to, not the phone.
    const proof = await this.otp.check(
      dto.phone,
      code,
      (p) =>
        p.channel !== 'EMAIL' ||
        (!!dto.email && normalizeEmail(dto.email) === p.sentTo),
    );
    if (!proof) throw new UnauthorizedException(INVALID_CODE);
    const passwordHash = password
      ? await argon2.hash(password, { type: argon2.argon2id })
      : undefined;
    const user = await this.users.create({
      ...profile,
      passwordHash,
      ...(proof.channel === 'EMAIL'
        ? { emailVerifiedAt: new Date() }
        : { phoneVerifiedAt: new Date() }),
    });
    await this.referrals.attachQuietly(user.id, referralCode, ip);
    return this.openSession(user, false, userAgent);
  }

  async login(
    dto: LoginDto,
    userAgent?: string,
  ): Promise<Session | MfaChallenge> {
    const user = await this.users.findByEmail(dto.email);
    const valid = await argon2.verify(
      user?.passwordHash ?? (await DUMMY_HASH),
      dto.password,
    );
    if (!user || !valid) throw new UnauthorizedException(INVALID);
    if (user.status !== 'ACTIVE')
      throw new ForbiddenException('Account suspended');
    if (isAdmin(user) && user.totpEnabledAt)
      return {
        mfaRequired: true,
        userId: user.id,
        remember: dto.remember ?? false,
      };
    return this.openSession(user, dto.remember ?? false, userAgent);
  }

  async loginWithPhone(dto: OtpLoginDto, userAgent?: string): Promise<Session> {
    const user = await this.users.findByPhone(dto.phone);
    // A mailed code counts only if the address is still the account's.
    const proof = await this.otp.check(
      dto.phone,
      dto.code,
      (p) =>
        !!user &&
        (p.channel !== 'EMAIL' ||
          (!!user.emailVerifiedAt && user.email === p.sentTo)),
    );
    if (!proof || !user) throw new UnauthorizedException(INVALID_CODE);
    if (user.status !== 'ACTIVE')
      throw new ForbiddenException('Account suspended');
    // An SMS code alone is too weak for back-office access.
    if (isAdmin(user)) throw new ForbiddenException('Use email and password');
    return this.openSession(user, dto.remember ?? false, userAgent);
  }

  async refresh(raw: string, userAgent?: string): Promise<Session> {
    const { userId, token } = await this.refreshTokens.rotate(raw, userAgent);
    const user = await this.users.findById(userId);
    if (!user || user.status !== 'ACTIVE') {
      await this.refreshTokens.revokeFamilyOf(token.token);
      throw new ForbiddenException('Account suspended');
    }
    return {
      user,
      accessToken: await this.accessTokens.sign(user, token.mfa),
      refreshToken: token,
    };
  }

  async logout(raw: string | undefined): Promise<void> {
    if (raw) await this.refreshTokens.revokeFamilyOf(raw);
  }

  /** For a user who just passed TOTP. */
  openVerifiedSession(
    user: User,
    persistent: boolean,
    userAgent?: string,
  ): Promise<Session> {
    return this.openSession(user, persistent, userAgent, true);
  }

  private async openSession(
    user: User,
    persistent: boolean,
    userAgent?: string,
    mfa = false,
  ): Promise<Session> {
    const [accessToken, refreshToken] = await Promise.all([
      this.accessTokens.sign(user, mfa),
      this.refreshTokens.issue(user.id, { persistent, mfa, userAgent }),
    ]);
    return { user, accessToken, refreshToken };
  }
}
