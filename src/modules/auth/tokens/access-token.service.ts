import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type {
  Role,
  User,
  UserStatus,
} from '../../../generated/prisma/client.js';

export interface AccessClaims {
  sub: string;
  role: Role;
  status: UserStatus;
  /** The session passed TOTP. */
  mfa: boolean;
}

export interface MfaChallengeClaims {
  sub: string;
  remember: boolean;
}

const MFA_PURPOSE = 'mfa';
export const MFA_CHALLENGE_TTL_SECONDS = 300;

@Injectable()
export class AccessTokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(
    user: Pick<User, 'id' | 'role' | 'status'>,
    mfa = false,
  ): Promise<string> {
    return this.jwt.signAsync(
      { role: user.role, status: user.status, mfa },
      { subject: user.id },
    );
  }

  /** Refuses MFA challenges: they share the signing key but must never open a session. */
  async verify(token: string): Promise<AccessClaims> {
    const claims = await this.jwt.verifyAsync<
      AccessClaims & { purpose?: string }
    >(token);
    if (claims.purpose !== undefined) throw new Error('Not an access token');
    return { ...claims, mfa: claims.mfa === true };
  }

  signMfaChallenge(userId: string, remember: boolean): Promise<string> {
    return this.jwt.signAsync(
      { purpose: MFA_PURPOSE, remember },
      { subject: userId, expiresIn: MFA_CHALLENGE_TTL_SECONDS },
    );
  }

  async verifyMfaChallenge(token: string): Promise<MfaChallengeClaims> {
    const claims = await this.jwt.verifyAsync<{
      sub: string;
      purpose?: string;
      remember?: boolean;
    }>(token);
    if (claims.purpose !== MFA_PURPOSE) throw new Error('Not an MFA challenge');
    return { sub: claims.sub, remember: claims.remember === true };
  }
}
