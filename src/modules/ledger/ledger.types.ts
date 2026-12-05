import type { LedgerAccountType } from '../../generated/prisma/client.js';

export type AccountRef = { type: LedgerAccountType; ownerId?: string };

export type Posting = {
  kind: string;
  referenceId?: string;
  createdBy?: string;
  entries: { account: AccountRef; amountXof: number }[];
};
