import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../../core/common/trim.transform.js';

const score = () => (target: object, key: string) => {
  ApiProperty({ minimum: 1, maximum: 3, description: '1 bad … 3 good' })(
    target,
    key,
  );
  IsInt()(target, key);
  Min(1)(target, key);
  Max(3)(target, key);
};

export class WellbeingDto {
  @score() appetite: number;
  @score() mood: number;
  @score() mobility: number;
  @score() memory: number;
  @score() home: number;
  @score() medsStock: number;
  @ApiProperty() @IsBoolean() urgent: boolean;
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class CompleteVisitDto {
  @ApiProperty({ minLength: 20, maxLength: 4000 })
  @Trim()
  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  report: string;
  @ApiPropertyOptional({ type: WellbeingDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => WellbeingDto)
  wellbeing?: WellbeingDto;
}
