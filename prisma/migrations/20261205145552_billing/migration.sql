-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "billing";

-- CreateEnum
CREATE TYPE "billing"."PaymentProvider" AS ENUM ('KKIAPAY', 'MANUAL', 'FAKE');

-- CreateEnum
CREATE TYPE "billing"."PaymentPurpose" AS ENUM ('POT_CONTRIBUTION');

-- CreateEnum
CREATE TYPE "billing"."PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "billing"."CycleStatus" AS ENUM ('OPEN', 'HOLDER_CALLED', 'PAID', 'DEFAULTED');

-- CreateEnum
CREATE TYPE "billing"."LedgerAccountType" AS ENUM ('PSP_CLEARING', 'PSP_FEES', 'CIRCLE_POT', 'COMPANION_PAYABLE', 'PLATFORM_REVENUE');

-- AlterTable
ALTER TABLE "growth"."referrals" ADD COLUMN     "program_id" UUID;

-- CreateTable
CREATE TABLE "billing"."payments" (
    "id" UUID NOT NULL,
    "payer_id" UUID NOT NULL,
    "circle_id" UUID NOT NULL,
    "purpose" "billing"."PaymentPurpose" NOT NULL,
    "amount_xof" INTEGER NOT NULL,
    "provider" "billing"."PaymentProvider" NOT NULL,
    "provider_ref" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "status" "billing"."PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "fees_xof" INTEGER,
    "failure_reason" TEXT,
    "note" TEXT,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."billing_cycles" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "amount_due_xof" INTEGER NOT NULL,
    "due_at" TIMESTAMP(3) NOT NULL,
    "holder_deadline_at" TIMESTAMP(3),
    "status" "billing"."CycleStatus" NOT NULL DEFAULT 'OPEN',
    "last_reminder_days" INTEGER,
    "settled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "billing_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."ledger_accounts" (
    "id" UUID NOT NULL,
    "type" "billing"."LedgerAccountType" NOT NULL,
    "owner_id" UUID,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."ledger_transactions" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "reference_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing"."ledger_entries" (
    "id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "amount_xof" INTEGER NOT NULL,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_ref_key" ON "billing"."payments"("provider_ref");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "billing"."payments"("idempotency_key");

-- CreateIndex
CREATE INDEX "payments_circle_id_created_at_idx" ON "billing"."payments"("circle_id", "created_at");

-- CreateIndex
CREATE INDEX "payments_payer_id_created_at_idx" ON "billing"."payments"("payer_id", "created_at");

-- CreateIndex
CREATE INDEX "billing_cycles_status_due_at_idx" ON "billing"."billing_cycles"("status", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_type_owner_id_key" ON "billing"."ledger_accounts"("type", "owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_transactions_kind_reference_id_key" ON "billing"."ledger_transactions"("kind", "reference_id");

-- CreateIndex
CREATE INDEX "ledger_entries_account_id_idx" ON "billing"."ledger_entries"("account_id");

-- AddForeignKey
ALTER TABLE "growth"."referrals" ADD CONSTRAINT "referrals_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "growth"."referral_programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_circle_id_fkey" FOREIGN KEY ("circle_id") REFERENCES "care"."care_circles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."billing_cycles" ADD CONSTRAINT "billing_cycles_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "visits"."subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "billing"."ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing"."ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "billing"."ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written: money rules the database itself enforces.
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount_xof" > 0);
ALTER TABLE "billing"."billing_cycles" ADD CONSTRAINT "billing_cycles_amount_positive" CHECK ("amount_due_xof" > 0);
ALTER TABLE "billing"."ledger_entries" ADD CONSTRAINT "ledger_entries_amount_not_zero" CHECK ("amount_xof" <> 0);

-- One cycle waiting for money per subscription.
CREATE UNIQUE INDEX "one_open_cycle" ON "billing"."billing_cycles" ("subscription_id") WHERE "status" IN ('OPEN', 'HOLDER_CALLED');

-- Platform accounts have no owner: NULLs are distinct in the regular unique index.
CREATE UNIQUE INDEX "one_platform_account" ON "billing"."ledger_accounts" ("type") WHERE "owner_id" IS NULL;
