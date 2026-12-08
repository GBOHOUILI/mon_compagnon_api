import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import {
  Role,
  UserStatus,
  VisitStatus,
} from '../../../generated/prisma/client.js';

// The team's own accounts are managed by the super admin, elsewhere.
export const CUSTOMER_ROLES = [
  Role.FAMILY,
  Role.SENIOR,
  Role.COMPANION,
  Role.AFFILIATE,
] as const;

export class ListUsersQueryDto {
  @ApiPropertyOptional({ enum: CUSTOMER_ROLES })
  @IsOptional()
  @IsIn(CUSTOMER_ROLES)
  role?: Role;
  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
  @ApiPropertyOptional({ description: 'Part of a name or a phone number' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() cursor?: string;
}

export class ListVisitsQueryDto {
  @ApiPropertyOptional({ enum: VisitStatus })
  @IsOptional()
  @IsEnum(VisitStatus)
  status?: VisitStatus;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601() to?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() cursor?: string;
}
