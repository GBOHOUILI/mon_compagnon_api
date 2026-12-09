import { ApiProperty } from '@nestjs/swagger';
import {
  Role,
  type User,
  UserStatus,
} from '../../../generated/prisma/client.js';

import { userPhotoUrl } from '../../../core/common/photo-url.js';
/** Public view of a user: never exposes the password hash. */
export class UserResponseDto {
  @ApiProperty() id: string;
  @ApiProperty({ nullable: true }) email: string | null;
  @ApiProperty({ example: '+2290197000000' }) phone: string;
  @ApiProperty({ nullable: true, example: 'BJ' }) countryCode: string | null;
  @ApiProperty() firstName: string;
  @ApiProperty() lastName: string;
  @ApiProperty({ enum: Role }) role: Role;
  @ApiProperty({ enum: UserStatus }) status: UserStatus;
  @ApiProperty() createdAt: Date;
  @ApiProperty({
    nullable: true,
    example: '/api/v1/users/…/photo?v=1765000000000',
  })
  photoUrl: string | null;

  /** A senior's avatar is the senior photo: the caller passes it. */
  static from(user: User, photoUrl = userPhotoUrl(user)): UserResponseDto {
    const {
      id,
      email,
      phone,
      countryCode,
      firstName,
      lastName,
      role,
      status,
      createdAt,
    } = user;
    return Object.assign(new UserResponseDto(), {
      id,
      email,
      phone,
      countryCode,
      firstName,
      lastName,
      role,
      status,
      createdAt,
      photoUrl,
    });
  }
}
