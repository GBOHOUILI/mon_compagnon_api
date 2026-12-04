import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { SubscriptionStatus } from '../../../generated/prisma/client.js';

export class CreatePlanDto {
  @ApiProperty({ example: 'STANDARD_2027' })
  @Matches(/^[A-Z0-9_]{3,40}$/)
  code: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(60) name: string;
  @ApiProperty() @IsInt() @Min(0) priceXof: number;
  @ApiProperty() @IsInt() @Min(0) visitsIncluded: number;
  @ApiProperty() @IsInt() @Min(15) visitMinutes: number;
  @ApiProperty({ description: 'Paid to the companion per visit' })
  @IsInt()
  @Min(0)
  companionFeeXof: number;
  @ApiProperty() @IsBoolean() wellbeingHistory: boolean;
}

/** Only the flag: a plan's terms never change once created. */
export class SetPlanActiveDto {
  @ApiProperty() @IsBoolean() active: boolean;
}

export class ChoosePlanDto {
  @ApiProperty({ example: 'STANDARD_2026' })
  @IsString()
  @IsNotEmpty()
  planCode: string;
}

export class SubscriptionsQuery {
  @ApiProperty({ enum: SubscriptionStatus })
  @IsEnum(SubscriptionStatus)
  status: SubscriptionStatus;
}
