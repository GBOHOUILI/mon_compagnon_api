import { ConflictException, Injectable } from '@nestjs/common';
import type { Role, User, UserStatus } from '../../generated/prisma/client.js';
import { seniorPhotoUrl, userPhotoUrl } from '../../core/common/photo-url.js';
import { UsersRepository } from './users.repository.js';

export interface NewUser {
  phone: string;
  email?: string;
  countryCode?: string;
  firstName: string;
  lastName: string;
  role: Role;
  passwordHash?: string;
  phoneVerifiedAt?: Date;
  emailVerifiedAt?: Date;
}

export const TOTP_MAX_FAILURES = 5;
export const TOTP_LOCK_MS = 15 * 60_000;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

/** Diaspora targeting needs a country; a Beninese number is enough to know it. */
const countryOf = (input: NewUser) =>
  input.countryCode ?? (input.phone.startsWith('+229') ? 'BJ' : null);

@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  findById(id: string) {
    return this.users.findById(id);
  }

  /** The account photo, or for a senior the photo on their senior record. */
  async photoUrlOf(user: User): Promise<string | null> {
    if (user.role !== 'SENIOR') return userPhotoUrl(user);
    const senior = await this.users.seniorPhotoOf(user.id);
    return senior && seniorPhotoUrl(senior);
  }

  findByEmail(email: string) {
    return this.users.findByEmail(normalizeEmail(email));
  }

  findByPhone(phone: string) {
    return this.users.findByPhone(phone);
  }

  async create(input: NewUser): Promise<User> {
    const email = input.email ? normalizeEmail(input.email) : null;
    if (await this.users.findByPhone(input.phone)) {
      throw new ConflictException('Phone already registered');
    }
    if (email && (await this.users.findByEmail(email))) {
      throw new ConflictException('Email already registered');
    }
    return this.users.create({
      ...input,
      email,
      countryCode: countryOf(input),
    });
  }

  /** Seed only: creates the user once, leaves an existing one untouched. */
  ensure(input: NewUser): Promise<User> {
    return this.users.upsertByPhone({
      ...input,
      email: input.email ? normalizeEmail(input.email) : null,
      countryCode: countryOf(input),
    });
  }

  setTotpSecret(id: string, secretEnc: Uint8Array<ArrayBuffer>): Promise<User> {
    return this.users.update(id, { totpSecretEnc: secretEnc });
  }

  enableTotp(id: string, at: Date): Promise<User> {
    return this.users.update(id, { totpEnabledAt: at });
  }

  recordTotpFailure(id: string, at: Date): Promise<void> {
    return this.users.recordTotpFailure(
      id,
      TOTP_MAX_FAILURES,
      new Date(at.getTime() + TOTP_LOCK_MS),
    );
  }

  recordTotpStep(id: string, step: number): Promise<boolean> {
    return this.users.recordTotpStep(id, step);
  }

  listAdmins(): Promise<User[]> {
    return this.users.listAdmins();
  }

  countActiveSuperAdmins(): Promise<number> {
    return this.users.countActiveSuperAdmins();
  }

  setStatus(id: string, status: UserStatus): Promise<void> {
    return this.users.setStatus(id, status, new Date());
  }
}
