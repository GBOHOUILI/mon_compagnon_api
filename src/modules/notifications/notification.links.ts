import type { NotificationKind, Role } from '../../generated/prisma/client.js';

type Space = 'FAMILY' | 'SENIOR' | 'COMPANION' | 'TEAM';

const PAYMENTS = { FAMILY: '/proche/paiements', SENIOR: '/senior/paiements' };

const PAGES: Record<NotificationKind, Partial<Record<Space, string>>> = {
  MESSAGE: {
    FAMILY: '/proche/messagerie',
    SENIOR: '/senior/messages',
    COMPANION: '/accompagnant/messagerie',
  },
  WELLBEING_ALERT: { FAMILY: '/proche/comptes-rendus', SENIOR: '/senior' },
  URGENT: { FAMILY: '/proche', SENIOR: '/senior' },
  REPORT_READY: { FAMILY: '/proche/comptes-rendus', SENIOR: '/senior/visites' },
  VISIT_REQUESTED: { COMPANION: '/accompagnant/missions' },
  VISIT_ACCEPTED: { FAMILY: '/proche/calendrier', SENIOR: '/senior/visites' },
  VISIT_DECLINED: { FAMILY: '/proche/calendrier', SENIOR: '/senior/visites' },
  VISIT_CANCELLED: {
    FAMILY: '/proche/calendrier',
    SENIOR: '/senior/visites',
    COMPANION: '/accompagnant/missions',
  },
  VERIFICATION_PENDING: { TEAM: '/admin/verifications' },
  POT_REMINDER: PAYMENTS,
  HOLDER_CALLED: PAYMENTS,
  PLAN_SUSPENDED: PAYMENTS,
  SENIOR_CONTRIBUTED: PAYMENTS,
  PAYOUT_SENT: { COMPANION: '/accompagnant/gains' },
};

const SPACE: Partial<Record<Role, Space>> = {
  FAMILY: 'FAMILY',
  SENIOR: 'SENIOR',
  COMPANION: 'COMPANION',
  ADMIN: 'TEAM',
  SUPER_ADMIN: 'TEAM',
};

/** The page of the recipient's own space where the event is seen. */
export function linkFor(kind: NotificationKind, role: Role): string {
  const space = SPACE[role];
  return (space && PAGES[kind][space]) ?? '/mon-espace';
}
