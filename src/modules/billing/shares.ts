import type { CircleRole, ShareMode } from '../../generated/prisma/client.js';

export type ShareMember = {
  userId: string;
  role: CircleRole;
  fixedShareXof: number | null;
};

/** The relatives, and the senior when they hold their own circle. */
export function isPayer(
  m: { userId: string; role: CircleRole },
  holderId?: string,
) {
  return m.role !== 'SENIOR' || m.userId === holderId;
}

/** What each paying member is expected to put in for one cycle. */
export function shares(
  mode: ShareMode,
  amountDueXof: number,
  members: ShareMember[],
  holderId?: string,
): Map<string, number> {
  const payers = members.filter((m) => isPayer(m, holderId));
  if (mode === 'FREE' || payers.length === 0) return new Map();
  if (mode === 'FIXED')
    return new Map(payers.map((m) => [m.userId, m.fixedShareXof ?? 0]));
  const each = Math.ceil(amountDueXof / payers.length);
  return new Map(payers.map((m) => [m.userId, each]));
}
