-- AlterEnum
ALTER TYPE "identity"."OtpChannel" ADD VALUE 'EMAIL';

-- AlterTable
ALTER TABLE "identity"."otp_challenges" ADD COLUMN     "sent_to" TEXT;

