import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { publicCompanionPhotoUrl } from '../../core/common/photo-url.js';
import { FieldCipher } from '../../core/crypto/field-cipher.js';
import {
  FILE_STORAGE,
  type FileStorage,
} from '../../core/storage/file-storage.js';
import { average, MIN_REVIEWS_SHOWN } from '../reviews/review.rules.js';
import { shownStats } from './public.rules.js';
import { PublicRepository } from './public.repository.js';

@Injectable()
export class PublicService {
  constructor(
    private readonly repo: PublicRepository,
    private readonly cipher: FieldCipher,
    @Inject(FILE_STORAGE) private readonly storage: FileStorage,
  ) {}

  async companions() {
    const rows = await this.repo.companions();
    const ratings = await this.repo.ratings(rows.map((c) => c.id));
    return rows.map((c) => {
      const mine = ratings
        .filter((r) => r.visit.companionId === c.id)
        .map((r) => r.rating);
      return {
        id: c.id,
        firstName: c.user.firstName,
        lastInitial: `${c.user.lastName.charAt(0).toUpperCase()}.`,
        city: c.city,
        languages: c.languages,
        bio: c.bio,
        photoUrl: publicCompanionPhotoUrl(c.id, c.user.photoUpdatedAt),
        rating: mine.length >= MIN_REVIEWS_SHOWN ? average(mine) : null,
        reviewCount: mine.length,
      };
    });
  }

  async companionPhoto(id: string): Promise<Buffer> {
    const key = await this.repo.companionPhotoKey(id);
    if (!key) throw new NotFoundException('Photo not found');
    return this.storage.get(key);
  }

  async testimonials() {
    const rows = await this.repo.testimonials();
    return rows.map((r) => ({
      id: r.id,
      quote: this.cipher.decrypt(r.commentEnc!),
      firstName: r.author.firstName,
      role: r.author.role,
      city: r.visit.senior.city,
      rating: r.rating,
    }));
  }

  async stats() {
    return shownStats(await this.repo.stats());
  }
}
