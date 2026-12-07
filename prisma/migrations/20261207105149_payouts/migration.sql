-- CreateEnum
CREATE TYPE "growth"."RewardType" AS ENUM ('REFERRER', 'WELCOME', 'COMMISSION');

-- CreateEnum
CREATE TYPE "billing"."PayoutStatus" AS ENUM ('DRAFT', 'APPROVED', 'SENT', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "billing"."LedgerAccountType" ADD VALUE 'AFFILIATE_PAYABLE';
ALTER TYPE "billing"."LedgerAccountType" ADD VALUE 'MARKETING_EXPENSE';

-- AlterTable
ALTER TABLE "growth"."referral_rewards" ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "source_id" UUID NOT NULL,
ADD COLUMN     "type" "growth"."RewardType" NOT NULL;

-- CreateTable
CREATE TABLE "billing"."payouts" (
    "id" UUID NOT NULL,
    "payee_id" UUID NOT NULL,
    "account_type" "billing"."LedgerAccountType" NOT NULL,
    "account_owner_id" UUID NOT NULL,
    "amount_xof" INTEGER NOT NULL,
    "status" "billing"."PayoutStatus" NOT NULL DEFAULT 'DRAFT',
    "momo_number_enc" BYTEA NOT NULL,
    "momo_operator" TEXT NOT NULL,
    "operator_ref" TEXT,
    "approved_by" UUID,
    "sent_by" UUID,
    "failure_note" TEXT,
    "approved_at" TIMESTAMP(3),
    "sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."payout_accounts" (
    "user_id" UUID NOT NULL,
    "momo_number_enc" BYTEA NOT NULL,
    "momo_operator" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payout_accounts_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payouts_operator_ref_key" ON "billing"."payouts"("operator_ref");

-- CreateIndex
CREATE INDEX "payouts_status_created_at_idx" ON "billing"."payouts"("status", "created_at");

-- CreateIndex
CREATE INDEX "referral_rewards_status_available_at_idx" ON "growth"."referral_rewards"("status", "available_at");

-- CreateIndex
CREATE UNIQUE INDEX "referral_rewards_referral_id_type_source_id_key" ON "growth"."referral_rewards"("referral_id", "type", "source_id");

-- AddForeignKey
ALTER TABLE "billing"."payouts" ADD CONSTRAINT "payouts_payee_id_fkey" FOREIGN KEY ("payee_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."payout_accounts" ADD CONSTRAINT "payout_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "billing"."payouts" ADD CONSTRAINT "payouts_amount_positive" CHECK ("amount_xof" > 0);

-- One payout waiting for approval or transfer per debt account.
CREATE UNIQUE INDEX "one_open_payout" ON "billing"."payouts" ("account_type", "account_owner_id") WHERE "status" IN ('DRAFT', 'APPROVED');
