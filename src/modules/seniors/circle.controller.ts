import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { CircleService } from './circle.service.js';
import {
  CircleResponseDto,
  MemberResponseDto,
} from './dto/member-response.dto.js';
import { UpdateCircleDto } from './dto/update-circle.dto.js';
import { UpdateMemberDto } from './dto/update-member.dto.js';

@ApiTags('seniors')
@Controller('seniors/:id')
export class CircleController {
  constructor(private readonly circle: CircleService) {}

  @Get('circle')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<CircleResponseDto> {
    return this.circle.get(id, user.id);
  }

  @Patch('circle')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCircleDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CircleResponseDto> {
    return this.circle.update(id, dto, user.id);
  }

  @Patch('members/:userId')
  updateMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MemberResponseDto> {
    return this.circle.updateMember(id, userId, dto, user.id);
  }

  @Delete('members/:userId')
  @HttpCode(204)
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.circle.removeMember(id, userId, user.id);
  }
}
