import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuditRepository } from './audit.repository.js';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditItem {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  ip: string | null;
  metadata: unknown;
  createdAt: Date;
}

const PAGE = 50;

@Injectable()
export class AuditService {
  constructor(private readonly audit: AuditRepository) {}

  record(entry: AuditEntry): Promise<void> {
    return this.audit.create({
      ...entry,
      metadata: entry.metadata as Prisma.InputJsonValue | undefined,
    });
  }

  async page(
    filter: { entity?: string; entityId?: string },
    cursor?: string,
  ): Promise<{ items: AuditItem[]; nextCursor: string | null }> {
    const rows = await this.audit.page(
      filter,
      cursor ? BigInt(cursor) : undefined,
      PAGE + 1,
    );
    const items = rows.slice(0, PAGE).map((row) => ({
      ...row,
      id: row.id.toString(),
    }));
    return {
      items,
      nextCursor: rows.length > PAGE ? items[items.length - 1].id : null,
    };
  }
}
