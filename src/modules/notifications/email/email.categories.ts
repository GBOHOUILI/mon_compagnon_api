import type {
  EmailCategory,
  NotificationKind,
} from '../../../generated/prisma/client.js';

/** null: always sent (alerts); undefined: never e-mailed, bell only. */
export const CATEGORY: Record<
  NotificationKind,
  EmailCategory | null | undefined
> = {
  MESSAGE: 'MESSAGES',
  WELLBEING_ALERT: null,
  URGENT: null,
  REPORT_READY: 'REPORTS',
  VISIT_ACCEPTED: 'VISITS',
  VISIT_DECLINED: 'VISITS',
  VISIT_CANCELLED: 'VISITS',
  VISIT_REQUESTED: undefined,
  VERIFICATION_PENDING: undefined,
};

export const ALERT_KINDS: NotificationKind[] = ['WELLBEING_ALERT', 'URGENT'];
