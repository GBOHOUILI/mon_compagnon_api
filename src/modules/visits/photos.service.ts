import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AuthUser } from '../../core/common/auth/current-user.decorator.js';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../../core/storage/file-storage.js';
import { detectFileType } from '../../core/storage/upload.js';
import type { Visit } from '../../generated/prisma/client.js';
import { ConsentsService } from '../consents/consents.service.js';
import { CircleAccess } from '../seniors/circle-access.service.js';
import { MissionsService } from './missions.service.js';
import { PhotosRepository } from './photos.repository.js';
import { VisitsRepository } from './visits.repository.js';

export const MAX_VISIT_PHOTOS = 5;
const IMAGES = ['image/jpeg', 'image/png'];

export interface UploadedPhoto {
  buffer: Buffer;
  size: number;
}

@Injectable()
export class PhotosService {
  constructor(
    private readonly photos: PhotosRepository,
    private readonly missions: MissionsService,
    private readonly visits: VisitsRepository,
    private readonly access: CircleAccess,
    private readonly consents: ConsentsService,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async add(visitId: string, userId: string, file: UploadedPhoto | undefined) {
    const visit = await this.inProgress(visitId, userId);
    if (!(await this.consents.isActive(visit.seniorId, 'PHOTOS')))
      throw new ConflictException('No photo consent');
    if (!file) throw new BadRequestException('file is required');
    const contentType = detectFileType(file.buffer);
    if (!contentType || !IMAGES.includes(contentType))
      throw new BadRequestException('File must be a JPEG or PNG');

    const storageKey = `visits/${visitId}/${randomUUID()}`;
    await this.storage.put(storageKey, file.buffer);
    const photo = await this.photos
      .add(
        { visitId, storageKey, contentType, sizeBytes: file.size },
        MAX_VISIT_PHOTOS,
      )
      .catch(async (e: unknown) => {
        await this.storage.delete(storageKey);
        throw e;
      });
    if (!photo) {
      await this.storage.delete(storageKey);
      throw new ConflictException('Too many photos');
    }
    // A consent withdrawn while the file was being written has already
    // cleaned up: without this second look the photo would outlive it.
    if (!(await this.consents.isActive(visit.seniorId, 'PHOTOS'))) {
      await this.photos.remove(photo.id);
      await this.storage.delete(storageKey);
      throw new ConflictException('No photo consent');
    }
    return { id: photo.id, createdAt: photo.createdAt };
  }

  async remove(visitId: string, photoId: string, userId: string) {
    await this.missions.own(visitId, userId);
    const photo = await this.photos.find(visitId, photoId);
    if (!photo) throw new NotFoundException('Photo not found');
    await this.inProgress(visitId, userId);
    await this.photos.remove(photo.id);
    await this.storage.delete(photo.storageKey);
  }

  /** The visit's circle or its own companion; anyone else sees no photo. */
  async read(visitId: string, photoId: string, user: AuthUser) {
    const photo = await this.photos.find(visitId, photoId);
    const visit = photo && (await this.visits.findById(visitId));
    const allowed =
      visit &&
      (await (
        user.role === 'COMPANION'
          ? this.missions.own(visitId, user.id)
          : this.access.require(visit.seniorId, user.id)
      ).then(
        () => true,
        (e: unknown) => {
          if (e instanceof NotFoundException) return false;
          throw e;
        },
      ));
    if (!photo || !allowed) throw new NotFoundException('Photo not found');
    return {
      data: await this.storage.get(photo.storageKey),
      contentType: photo.contentType,
    };
  }

  async listFor(visitId: string) {
    return (await this.photos.list([visitId])).map(({ id, createdAt }) => ({
      id,
      createdAt,
    }));
  }

  /** Rows first: a file that fails to go leaves nothing anyone can open. */
  async deleteForSenior(seniorId: string): Promise<void> {
    for (const key of await this.photos.removeForSenior(seniorId))
      await this.storage.delete(key);
  }

  private async inProgress(visitId: string, userId: string): Promise<Visit> {
    const visit = await this.missions.own(visitId, userId);
    if (visit.status !== 'IN_PROGRESS')
      throw new ConflictException('Visit is not in progress');
    return visit;
  }
}
