import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import {
  CompanionDecisionDto,
  DocumentDecisionDto,
  QueueItemDto,
  VerificationQueueQuery,
} from '../companions/dto/review.dto.js';
import { DocumentResponseDto } from '../companions/dto/upload-document.dto.js';
import { VerificationService } from '../companions/verification.service.js';

@ApiTags('admin')
@RequirePermission(AdminPermission.OPS)
@Controller('admin/verifications')
export class VerificationsController {
  constructor(private readonly verification: VerificationService) {}

  @Get()
  queue(@Query() query: VerificationQueueQuery): Promise<QueueItemDto[]> {
    return this.verification.queue(query.status);
  }

  /** Every read of an identity document is audited. */
  @Get(':companionId/documents/:docId/file')
  @Header('Cache-Control', 'no-store')
  async file(
    @Param('companionId', ParseUUIDPipe) companionId: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<StreamableFile> {
    const { data, contentType } = await this.verification.readFile(
      companionId,
      docId,
      user.id,
    );
    return new StreamableFile(data, {
      type: contentType,
      disposition: 'inline',
      length: data.length,
    });
  }

  @Post(':companionId/documents/:docId')
  @HttpCode(200)
  decideDocument(
    @Param('companionId', ParseUUIDPipe) companionId: string,
    @Param('docId', ParseUUIDPipe) docId: string,
    @Body() dto: DocumentDecisionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<DocumentResponseDto> {
    return this.verification.decideDocument(companionId, docId, dto, user.id);
  }

  @Post(':companionId')
  @HttpCode(200)
  decideCompanion(
    @Param('companionId', ParseUUIDPipe) companionId: string,
    @Body() dto: CompanionDecisionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.verification.decideCompanion(companionId, dto, user.id);
  }
}
