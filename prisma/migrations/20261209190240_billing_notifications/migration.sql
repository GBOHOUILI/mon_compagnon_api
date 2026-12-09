-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ops"."NotificationKind" ADD VALUE 'POT_REMINDER';
ALTER TYPE "ops"."NotificationKind" ADD VALUE 'HOLDER_CALLED';
ALTER TYPE "ops"."NotificationKind" ADD VALUE 'PLAN_SUSPENDED';
ALTER TYPE "ops"."NotificationKind" ADD VALUE 'SENIOR_CONTRIBUTED';
ALTER TYPE "ops"."NotificationKind" ADD VALUE 'PAYOUT_SENT';
