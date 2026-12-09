-- CreateEnum
CREATE TYPE "ops"."EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "identity"."EmailCategory" AS ENUM ('MESSAGES', 'REPORTS', 'VISITS');

-- AlterTable
ALTER TABLE "identity"."users" ADD COLUMN     "email_verified_at" TIMESTAMP(3),
ADD COLUMN     "muted_email" "identity"."EmailCategory"[] DEFAULT ARRAY[]::"identity"."EmailCategory"[];

-- AlterTable
ALTER TABLE "ops"."notifications" ADD COLUMN     "email_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "email_due_at" TIMESTAMP(3),
ADD COLUMN     "email_sent_at" TIMESTAMP(3),
ADD COLUMN     "email_status" "ops"."EmailStatus";

-- CreateTable
CREATE TABLE "identity"."email_verifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_verifications_token_hash_key" ON "identity"."email_verifications"("token_hash");

-- CreateIndex
CREATE INDEX "email_verifications_user_id_idx" ON "identity"."email_verifications"("user_id");

-- CreateIndex
CREATE INDEX "notifications_email_status_email_due_at_idx" ON "ops"."notifications"("email_status", "email_due_at");

-- AddForeignKey
ALTER TABLE "identity"."email_verifications" ADD CONSTRAINT "email_verifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
