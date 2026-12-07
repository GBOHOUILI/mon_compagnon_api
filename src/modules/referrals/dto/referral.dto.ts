import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  QualifyRule,
  RewardKind,
  Role,
} from '../../../generated/prisma/client.js';

const upper = Transform(({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value,
);
const PEOPLE = [Role.FAMILY, Role.SENIOR, Role.COMPANION, Role.AFFILIATE];
// Only clients are brought by a code, and a paid month is what earns.
export const REFERABLE: Role[] = [Role.FAMILY, Role.SENIOR];
const RULES = [QualifyRule.FIRST_PAYMENT];

export class CreateCampaignCodeDto {
  @ApiProperty({ example: 'EGLISE-AKPAKPA' })
  @upper
  @Matches(/^[A-Z0-9-]{4,24}$/)
  code: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) label: string;
}

export class SetActiveDto {
  @ApiProperty() @IsBoolean() active: boolean;
}

export class CreateProgramDto {
  @ApiProperty({ example: 'FAMILY_FAMILY_2026' })
  @Matches(/^[A-Z0-9_]{3,40}$/)
  code: string;
  @ApiProperty({ enum: PEOPLE }) @IsIn(PEOPLE) referrerRole: Role;
  @ApiProperty({ enum: REFERABLE }) @IsIn(REFERABLE) referredRole: Role;
  @ApiProperty({ enum: RewardKind }) @IsEnum(RewardKind) rewardKind: RewardKind;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  referrerRewardXof?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  referredDiscountXof?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  referredDiscountPercent?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  commissionPercent?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  commissionMonths?: number;
  @ApiProperty({ enum: RULES }) @IsIn(RULES) qualifyRule: QualifyRule;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) qualifyCount?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) holdDays?: number;
  @ApiProperty() @IsInt() @Min(0) monthlyCapPerReferrer: number;
}
