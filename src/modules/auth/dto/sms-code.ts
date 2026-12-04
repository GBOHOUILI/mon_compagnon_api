import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

/** A 6-digit code received by SMS. */
export const SmsCode = () =>
  applyDecorators(
    ApiProperty({ example: '123456' }),
    IsString(),
    Matches(/^\d{6}$/, { message: 'code must be 6 digits' }),
  );
