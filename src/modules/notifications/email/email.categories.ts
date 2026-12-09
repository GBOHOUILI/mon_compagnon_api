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
  // Money: they replace the SMS, so they cannot be muted.
  POT_REMINDER: null,
  HOLDER_CALLED: null,
  PLAN_SUSPENDED: null,
  SENIOR_CONTRIBUTED: null,
  PAYOUT_SENT: null,
};

export const ALERT_KINDS: NotificationKind[] = ['WELLBEING_ALERT', 'URGENT'];
