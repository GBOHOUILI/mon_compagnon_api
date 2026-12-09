import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  DocumentType,
  Prisma,
  VerificationDocument,
} from '../../generated/prisma/client.js';
import { REQUIRED_DOCUMENTS } from './companions.service.js';

@Injectable()
export class DocumentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(companionId: string): Promise<VerificationDocument[]> {
    return this.prisma.verificationDocument.findMany({
      where: { companionId },
      orderBy: { createdAt: 'asc' },
    });
  }

  findOfType(
    companionId: string,
    type: DocumentType,
  ): Promise<VerificationDocument | null> {
    return this.prisma.verificationDocument.findFirst({
      where: { companionId, type },
    });
  }

  /**
   * Swaps in the new document and, once every required one is held and none
   * rejected, moves an INCOMPLETE or REJECTED profile to PENDING.
   */
  replace(
    data: Prisma.VerificationDocumentUncheckedCreateInput,
    previousId: string | null,
  ): Promise<{ doc: VerificationDocument; submitted: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      if (previousId)
        await tx.verificationDocument.delete({ where: { id: previousId } });
      const doc = await tx.verificationDocument.create({ data });
      const docs = await tx.verificationDocument.findMany({
        where: {
          companionId: data.companionId,
          type: { in: REQUIRED_DOCUMENTS },
        },
        select: { type: true, status: true },
      });
      const complete =
        new Set(docs.map((d) => d.type)).size === REQUIRED_DOCUMENTS.length &&
        docs.every((d) => d.status !== 'REJECTED');
      const moved = !complete
        ? { count: 0 }
        : await tx.companionProfile.updateMany({
            where: {
              id: data.companionId,
              verificationStatus: { in: ['INCOMPLETE', 'REJECTED'] },
            },
            data: { verificationStatus: 'PENDING', rejectReason: null },
          });
      // Submitted: the file just became complete and waits for the team.
      return { doc, submitted: moved.count > 0 };
    });
  }
}
