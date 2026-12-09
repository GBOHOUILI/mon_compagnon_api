import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  type AuthUser,
  CurrentUser,
} from '../../core/common/auth/current-user.decorator.js';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { Roles } from '../../core/common/auth/roles.decorator.js';
import { AdminPermission, Role } from '../../generated/prisma/client.js';
import { HideReviewDto, ReviewDto } from './dto/review.dto.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('reviews')
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  // The senior and their relatives; the companion never rates themself.
  @Roles(Role.FAMILY, Role.SENIOR)
  @Put('visits/:id/review')
  write(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.write(id, user.id, dto);
  }

  @Roles(Role.FAMILY, Role.SENIOR)
  @Delete('visits/:id/review')
  @HttpCode(204)
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.withdraw(id, user.id);
  }

  @Roles(Role.FAMILY, Role.SENIOR)
  @Delete('visits/:id/review/publication')
  @HttpCode(204)
  withdrawConsent(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.withdrawConsent(id, user.id);
  }

  @Roles(Role.FAMILY, Role.SENIOR)
  @Get('seniors/:id/reviews')
  forSenior(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.forSenior(id, user.id);
  }

  @Roles(Role.COMPANION)
  @Get('companions/me/reviews')
  mine(@CurrentUser() user: AuthUser) {
    return this.reviews.forCompanion(user.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @Get('admin/reviews')
  @ApiQuery({
    name: 'low',
    required: false,
    description: 'true: 2 stars or less',
  })
  @ApiQuery({
    name: 'publishable',
    required: false,
    description: 'true: agreed to be quoted, with a comment, not hidden',
  })
  team(
    @Query('low') low: string | undefined,
    @Query('publishable') publishable: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const filter =
      publishable === 'true' ? 'publishable' : low === 'true' ? 'low' : 'all';
    return this.reviews.forTeam(filter, user.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @Post('admin/reviews/:id/publish')
  @HttpCode(200)
  publish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.publish(id, user.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @Post('admin/reviews/:id/unpublish')
  @HttpCode(200)
  unpublish(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.unpublish(id, user.id);
  }

  @RequirePermission(AdminPermission.OPS)
  @Post('admin/reviews/:id/hide')
  @HttpCode(200)
  hide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HideReviewDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.hide(id, dto, user.id);
  }
}
