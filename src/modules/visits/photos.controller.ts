import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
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
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { MAX_UPLOAD_BYTES } from '../../core/storage/upload.js';
import { Role } from '../../generated/prisma/client.js';
import { PhotosService, type UploadedPhoto } from './photos.service.js';

@ApiTags('visits')
@Controller('visits/:id/photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Roles(Role.COMPANION)
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'JPEG or PNG, 5 MB max',
        },
      },
    },
  })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
    }),
  )
  add(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedPhoto | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.photos.add(id, user.id, file);
  }

  @Roles(Role.COMPANION)
  @Delete(':photoId')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.photos.remove(id, photoId, user.id);
  }

  @Roles(Role.FAMILY, Role.SENIOR, Role.COMPANION)
  @Get(':photoId')
  // A private picture: never kept by a shared cache nor by the browser.
  @Header('Cache-Control', 'private, no-store')
  async read(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const { data, contentType } = await this.photos.read(id, photoId, user);
    return new StreamableFile(data, {
      type: contentType,
      length: data.length,
    });
  }
}
