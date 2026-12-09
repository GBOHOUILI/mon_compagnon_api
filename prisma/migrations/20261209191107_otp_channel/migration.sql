-- CreateEnum
CREATE TYPE "identity"."OtpChannel" AS ENUM ('WHATSAPP', 'SMS');

-- AlterTable
ALTER TABLE "identity"."otp_challenges" ADD COLUMN     "channel" "identity"."OtpChannel" NOT NULL DEFAULT 'SMS',
ADD COLUMN     "provider_message_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "otp_challenges_provider_message_id_key" ON "identity"."otp_challenges"("provider_message_id");

