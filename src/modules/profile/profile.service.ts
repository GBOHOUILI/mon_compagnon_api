import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../core/common/auth/current-user.decorator.js';
import { seniorPhotoUrl, userPhotoUrl } from '../../core/common/photo-url.js';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../../core/storage/file-storage.js';
import { avatarFrom, type UploadedImage } from '../../core/storage/image.js';
import { AdminGrantsService } from '../admin/admin-grants.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  COMPANION_WINDOW_MS,
  MessagesService,
} from '../messages/messages.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { UserResponseDto } from '../users/dto/user-response.dto.js';
import { UsersService } from '../users/users.service.js';
import type { PhotoUrlDto, UpdateMeDto } from './dto/update-me.dto.js';
import { ProfileRepository } from './profile.repository.js';

type Target = NonNullable<Awaited<ReturnType<ProfileRepository['user']>>>;

// The reviewers compare it with the ID card, so it no longer moves.
const NAME_FROZEN = ['PENDING', 'VERIFIED'];

@Injectable()
export class ProfileService {
  constructor(
    private readonly profiles: ProfileRepository,
    private readonly access: CircleAccess,
    private readonly messages: MessagesService,
    private readonly grants: AdminGrantsService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async rename(user: AuthUser, dto: UpdateMeDto): Promise<UserResponseDto> {
    const me = await this.profiles.user(user.id);
    if (!me) throw new NotFoundException('User not found');
    const status = me.companionProfile?.verificationStatus;
    if (status && NAME_FROZEN.includes(status))
      throw new ConflictException('Name is checked against the ID card');
    const updated = await this.profiles.rename(user.id, dto);
    await this.audit.record({
      actorId: user.id,
      action: 'user.profile.updated',
      entity: 'user',
      entityId: user.id,
      // The validated DTO also carries the fields left out, as undefined.
      metadata: {
        fields: Object.keys(dto).filter(
          (k) => dto[k as keyof UpdateMeDto] !== undefined,
        ),
      },
    });
    return UserResponseDto.from(updated, await this.users.photoUrlOf(updated));
  }

  async setUserPhoto(
    user: AuthUser,
    file: UploadedImage | undefined,
  ): Promise<PhotoUrlDto> {
    this.notSenior(user);
    const at = await this.store(
      `profiles/users/${user.id}`,
      await avatarFrom(file),
      (key, when) => this.profiles.swapUserPhoto(user.id, key, when),
    );
    return { photoUrl: userPhotoUrl({ id: user.id, photoUpdatedAt: at }) };
  }

  async removeUserPhoto(user: AuthUser): Promise<void> {
    await this.drop(await this.profiles.swapUserPhoto(user.id, null, null));
  }

  async readUserPhoto(viewer: AuthUser, id: string): Promise<Buffer> {
    const target = await this.profiles.user(id);
    if (!target?.photoKey || !(await this.canSee(viewer, target)))
      throw new NotFoundException('Photo not found');
    return this.storage.get(target.photoKey);
  }

  async setSeniorPhoto(
    seniorId: string,
    user: AuthUser,
    file: UploadedImage | undefined,
  ): Promise<PhotoUrlDto> {
    await this.access.require(seniorId, user.id, {
      roles: ['HOLDER', 'SENIOR'],
    });
    const at = await this.store(
      `profiles/seniors/${seniorId}`,
      await avatarFrom(file),
      (key, when) => this.profiles.swapSeniorPhoto(seniorId, key, when),
    );
    return { photoUrl: seniorPhotoUrl({ id: seniorId, photoUpdatedAt: at }) };
  }

  async removeSeniorPhoto(seniorId: string, user: AuthUser): Promise<void> {
    await this.access.require(seniorId, user.id, {
      roles: ['HOLDER', 'SENIOR'],
    });
    await this.drop(await this.profiles.swapSeniorPhoto(seniorId, null, null));
  }

  /** Whoever may open the senior's thread, and support. */
  async readSeniorPhoto(viewer: AuthUser, seniorId: string): Promise<Buffer> {
    const senior = await this.profiles.senior(seniorId);
    const allowed =
      senior?.photoKey &&
      ((await this.messages.canOpen(seniorId, viewer.id)) ||
        (await this.grants.has(viewer.id, viewer.role, 'SUPPORT')));
    if (!senior?.photoKey || !allowed)
      throw new NotFoundException('Photo not found');
    return this.storage.get(senior.photoKey);
  }

  private async canSee(viewer: AuthUser, target: Target): Promise<boolean> {
    if (viewer.id === target.id) return true;
    // Families choose among verified companions: their face is part of it.
    if (target.companionProfile?.verificationStatus === 'VERIFIED') return true;
    if (await this.grants.has(viewer.id, viewer.role, 'SUPPORT')) return true;
    if (
      target.role === 'COMPANION' &&
      (await this.grants.has(viewer.id, viewer.role, 'OPS'))
    )
      return true;
    if (await this.profiles.sharesCircle(viewer.id, target.id)) return true;
    const since = new Date(Date.now() - COMPANION_WINDOW_MS);
    if (viewer.role === 'COMPANION')
      return this.profiles.sharesThread(viewer.id, target.id, since);
    if (target.role === 'COMPANION')
      return this.profiles.sharesThread(target.id, viewer.id, since);
    return false;
  }

  /** New file first, then the row; the replaced file goes last. */
  private async store(
    dir: string,
    data: Buffer,
    swap: (key: string, at: Date) => Promise<string | null>,
  ): Promise<Date> {
    const key = `${dir}/${randomUUID()}`;
    const at = new Date();
    await this.storage.put(key, data);
    const previous = await swap(key, at).catch(async (e: unknown) => {
      await this.storage.delete(key);
      throw e;
    });
    await this.drop(previous);
    return at;
  }

  private async drop(key: string | null) {
    if (key) await this.storage.delete(key);
  }

  private notSenior(user: AuthUser) {
    // A senior's face is the photo on their senior record, set there.
    if (user.role === 'SENIOR')
      throw new ForbiddenException('Use the senior photo');
  }
}
