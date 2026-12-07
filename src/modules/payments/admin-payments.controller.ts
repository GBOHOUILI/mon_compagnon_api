import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../core/common/auth/permissions.decorator.js';
import { AdminPermission } from '../../generated/prisma/client.js';
import { PaymentsService } from './payments.service.js';

@ApiTags('payments')
@Controller('admin/payments')
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @RequirePermission(AdminPermission.FINANCE)
  @Get()
  received() {
    return this.payments.received();
  }
}
