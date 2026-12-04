-- AlterTable
ALTER TABLE "identity"."users" ADD COLUMN     "totp_failed_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "totp_locked_until" TIMESTAMP(3);

