import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../core/common/auth/public.decorator.js';
import { PublicService } from './public.service.js';

// Short caches: a companion or an author who opts out leaves the site quickly.
@ApiTags('public')
@Public()
@Controller('public')
export class PublicController {
  constructor(private readonly site: PublicService) {}

  @Get('companions')
  @Header('Cache-Control', 'public, max-age=300')
  companions() {
    return this.site.companions();
  }

  @Get('companions/:id/photo')
  @Header('Cache-Control', 'public, max-age=300')
  async companionPhoto(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const data = await this.site.companionPhoto(id);
    return new StreamableFile(data, {
      type: 'image/jpeg',
      length: data.length,
    });
  }

  @Get('testimonials')
  @Header('Cache-Control', 'public, max-age=300')
  testimonials() {
    return this.site.testimonials();
  }

  @Get('stats')
  @Header('Cache-Control', 'public, max-age=3600')
  stats() {
    return this.site.stats();
  }
}
