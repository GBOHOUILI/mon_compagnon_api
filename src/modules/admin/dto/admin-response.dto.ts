import { ApiProperty } from '@nestjs/swagger';
import {
  AdminPermission,
  type User,
} from '../../../generated/prisma/client.js';
import { UserResponseDto } from '../../users/dto/user-response.dto.js';

export class AdminResponseDto extends UserResponseDto {
  @ApiProperty({ enum: AdminPermission, isArray: true })
  permissions: AdminPermission[];
  @ApiProperty() mfaEnabled: boolean;

  static fromAdmin(
    user: User,
    permissions: AdminPermission[],
  ): AdminResponseDto {
    return Object.assign(new AdminResponseDto(), UserResponseDto.from(user), {
      permissions,
      mfaEnabled: user.totpEnabledAt !== null,
    });
  }
}
