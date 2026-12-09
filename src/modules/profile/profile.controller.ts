import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import type { UploadedImage } from '../../core/storage/image.js';
import { MAX_UPLOAD_BYTES } from '../../core/storage/upload.js';
import type { UserResponseDto } from '../users/dto/user-response.dto.js';
import { type PhotoUrlDto, UpdateMeDto } from './dto/update-me.dto.js';
import { ProfileService } from './profile.service.js';

const PHOTO_BODY = {
  schema: {
    type: 'object',
    required: ['file'],
    properties: {
      file: {
        type: 'string',
        format: 'binary',
        description: 'JPEG or PNG, 5 MB max; stored as a 512 px JPEG',
      },
    },
  },
};
const photoUpload = () =>
  UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  );
const jpeg = (data: Buffer) =>
  new StreamableFile(data, { type: 'image/jpeg', length: data.length });

@ApiTags('profile')
@Controller()
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Patch('users/me')
  rename(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateMeDto,
  ): Promise<UserResponseDto> {
    return this.profile.rename(user, dto);
  }

  @Put('users/me/photo')
  @ApiConsumes('multipart/form-data')
  @ApiBody(PHOTO_BODY)
  @photoUpload()
  setUserPhoto(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: UploadedImage | undefined,
  ): Promise<PhotoUrlDto> {
    return this.profile.setUserPhoto(user, file);
  }

  @Delete('users/me/photo')
  @HttpCode(204)
  removeUserPhoto(@CurrentUser() user: AuthUser) {
    return this.profile.removeUserPhoto(user);
  }

  @Get('users/:id/photo')
  // The URL changes with the photo; access may end, so not kept for long.
  @Header('Cache-Control', 'private, max-age=3600')
  async readUserPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    return jpeg(await this.profile.readUserPhoto(user, id));
  }

  @Put('seniors/:id/photo')
  @ApiConsumes('multipart/form-data')
  @ApiBody(PHOTO_BODY)
  @photoUpload()
  setSeniorPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: UploadedImage | undefined,
  ): Promise<PhotoUrlDto> {
    return this.profile.setSeniorPhoto(id, user, file);
  }

  @Delete('seniors/:id/photo')
  @HttpCode(204)
  removeSeniorPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.profile.removeSeniorPhoto(id, user);
  }

  @Get('seniors/:id/photo')
  @Header('Cache-Control', 'private, max-age=3600')
  async readSeniorPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    return jpeg(await this.profile.readSeniorPhoto(user, id));
  }
}
