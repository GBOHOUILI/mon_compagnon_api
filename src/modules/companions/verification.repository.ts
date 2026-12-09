import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import type {
  DocumentStatus,
  VerificationDocument,
  VerificationStatus,
} from '../../generated/prisma/client.js';

@Injectable()
export class VerificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  queue(status: VerificationStatus) {
    return this.prisma.companionProfile.findMany({
      where: { verificationStatus: status },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            photoUpdatedAt: true,
          },
        },
        documents: {
          select: { id: true, type: true, status: true },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: { updatedAt: 'asc' },
    });
  }

  findProfile(id: string) {
    return this.prisma.companionProfile.findUnique({
      where: { id },
      include: {
        documents: { select: { type: true, status: true } },
        user: { select: { photoKey: true } },
      },
    });
  }

  findDocument(
    companionId: string,
    id: string,
  ): Promise<VerificationDocument | null> {
    return this.prisma.verificationDocument.findFirst({
      where: { id, companionId },
    });
  }

  decideDocument(
    id: string,
    status: DocumentStatus,
    reviewerId: string,
    reason: string | null,
    at: Date,
  ): Promise<VerificationDocument> {
    return this.prisma.verificationDocument.update({
      where: { id },
      data: {
        status,
        reviewedBy: reviewerId,
        reviewedAt: at,
        rejectReason: reason,
      },
    });
  }

  /**
   * Moves the profile only if it is still in `from`, so two reviewers acting
   * at once cannot both apply a decision. Suspension also ends the
   * companion's sessions.
   */
  async transition(
    id: string,
    from: VerificationStatus,
    to: VerificationStatus,
    data: {
      verifiedAt?: Date;
      verifiedBy?: string;
      rejectReason?: string | null;
    },
    revokeSessionsOf?: { userId: string; at: Date },
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.companionProfile.updateMany({
        where: { id, verificationStatus: from },
        data: { verificationStatus: to, ...data },
      });
      if (count === 1 && revokeSessionsOf)
        await tx.refreshToken.updateMany({
          where: { userId: revokeSessionsOf.userId, revokedAt: null },
          data: { revokedAt: revokeSessionsOf.at },
        });
      return count === 1;
    });
  }
}
