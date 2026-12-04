-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "growth";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "visits";

-- CreateEnum
CREATE TYPE "ops"."ConsentType" AS ENUM ('PHOTOS', 'WELLBEING', 'AD_TARGETING', 'MARKETING_PIXEL', 'SENIOR_PURCHASES');

-- CreateEnum
CREATE TYPE "visits"."SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'HOLDER_CALLED', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "visits"."VisitKind" AS ENUM ('INCLUDED', 'EXTRA');

-- CreateEnum
CREATE TYPE "visits"."VisitStatus" AS ENUM ('PLANNED', 'CONFIRMED', 'IN_PROGRESS', 'DONE', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "visits"."AlertRule" AS ENUM ('URGENT', 'TWO_DROPS', 'SHARP_DROP');

-- CreateEnum
CREATE TYPE "visits"."AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "growth"."ReferralCodeKind" AS ENUM ('PERSONAL', 'CAMPAIGN');

-- CreateEnum
CREATE TYPE "growth"."ReferralStatus" AS ENUM ('PENDING', 'QUALIFIED', 'REWARDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "growth"."RewardKind" AS ENUM ('CREDIT', 'CASH');

-- CreateEnum
CREATE TYPE "growth"."RewardStatus" AS ENUM ('HELD', 'AVAILABLE', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "growth"."QualifyRule" AS ENUM ('FIRST_PAID_VISIT', 'COMPANION_VISITS');

-- AlterEnum
ALTER TYPE "identity"."AdminPermission" ADD VALUE 'MARKETING';

-- AlterEnum
ALTER TYPE "identity"."Role" ADD VALUE 'AFFILIATE';

-- CreateTable
CREATE TABLE "ops"."consents" (
    "id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "type" "ops"."ConsentType" NOT NULL,
    "granted_by" UUID NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops"."platform_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "visits"."plans" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price_xof" INTEGER NOT NULL,
    "visits_included" INTEGER NOT NULL,
    "visit_minutes" INTEGER NOT NULL DEFAULT 120,
    "companion_fee_xof" INTEGER NOT NULL,
    "wellbeing_history" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."subscriptions" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "circle_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "status" "visits"."SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "current_period_start" TIMESTAMP(3),
    "current_period_end" TIMESTAMP(3),
    "activated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."visits" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "companion_id" UUID NOT NULL,
    "subscription_id" UUID,
    "kind" "visits"."VisitKind" NOT NULL,
    "status" "visits"."VisitStatus" NOT NULL DEFAULT 'PLANNED',
    "scheduled_start" TIMESTAMP(3) NOT NULL,
    "scheduled_end" TIMESTAMP(3) NOT NULL,
    "activity" TEXT,
    "requested_by" UUID NOT NULL,
    "check_in_at" TIMESTAMP(3),
    "check_out_at" TIMESTAMP(3),
    "cancelled_by" UUID,
    "cancel_reason" TEXT,
    "late_cancel_fee_xof" INTEGER,
    "late_cancel_companion_share_xof" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."visit_credits" (
    "id" UUID NOT NULL,
    "circle_id" UUID NOT NULL,
    "source_visit_id" UUID NOT NULL,
    "used_by_visit_id" UUID,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_credits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."visit_reports" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "text_enc" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."wellbeing_checks" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "appetite" INTEGER NOT NULL,
    "mood" INTEGER NOT NULL,
    "mobility" INTEGER NOT NULL,
    "memory" INTEGER NOT NULL,
    "home" INTEGER NOT NULL,
    "meds_stock" INTEGER NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "note_enc" BYTEA,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wellbeing_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visits"."wellbeing_alerts" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "indicator" TEXT,
    "rule" "visits"."AlertRule" NOT NULL,
    "status" "visits"."AlertStatus" NOT NULL DEFAULT 'OPEN',
    "handled_by" UUID,
    "resolution_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wellbeing_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth"."referral_programs" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "referrer_role" "identity"."Role" NOT NULL,
    "referred_role" "identity"."Role" NOT NULL,
    "reward_kind" "growth"."RewardKind" NOT NULL,
    "referrer_reward_xof" INTEGER NOT NULL DEFAULT 0,
    "referred_discount_xof" INTEGER NOT NULL DEFAULT 0,
    "commission_percent" INTEGER,
    "commission_months" INTEGER,
    "qualify_rule" "growth"."QualifyRule" NOT NULL,
    "qualify_count" INTEGER NOT NULL DEFAULT 1,
    "hold_days" INTEGER NOT NULL DEFAULT 14,
    "monthly_cap_per_referrer" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth"."referral_codes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "growth"."ReferralCodeKind" NOT NULL,
    "owner_id" UUID,
    "label" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth"."referrals" (
    "id" UUID NOT NULL,
    "code_id" UUID NOT NULL,
    "referrer_id" UUID,
    "referred_id" UUID NOT NULL,
    "status" "growth"."ReferralStatus" NOT NULL DEFAULT 'PENDING',
    "reject_reason" TEXT,
    "ip_hash" TEXT,
    "qualified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referrals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "growth"."referral_rewards" (
    "id" UUID NOT NULL,
    "referral_id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "kind" "growth"."RewardKind" NOT NULL,
    "amount_xof" INTEGER NOT NULL,
    "status" "growth"."RewardStatus" NOT NULL DEFAULT 'HELD',
    "available_at" TIMESTAMP(3),
    "ledger_transaction_id" UUID,
    "payout_id" UUID,
    "approved_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "consents_subject_id_type_idx" ON "ops"."consents"("subject_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "visits"."plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_senior_id_key" ON "visits"."subscriptions"("senior_id");

-- CreateIndex
CREATE INDEX "visits_companion_id_scheduled_start_idx" ON "visits"."visits"("companion_id", "scheduled_start");

-- CreateIndex
CREATE INDEX "visits_senior_id_scheduled_start_idx" ON "visits"."visits"("senior_id", "scheduled_start");

-- CreateIndex
CREATE UNIQUE INDEX "visit_credits_source_visit_id_key" ON "visits"."visit_credits"("source_visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "visit_credits_used_by_visit_id_key" ON "visits"."visit_credits"("used_by_visit_id");

-- CreateIndex
CREATE INDEX "visit_credits_circle_id_idx" ON "visits"."visit_credits"("circle_id");

-- CreateIndex
CREATE UNIQUE INDEX "visit_reports_visit_id_key" ON "visits"."visit_reports"("visit_id");

-- CreateIndex
CREATE UNIQUE INDEX "wellbeing_checks_visit_id_key" ON "visits"."wellbeing_checks"("visit_id");

-- CreateIndex
CREATE INDEX "wellbeing_checks_senior_id_created_at_idx" ON "visits"."wellbeing_checks"("senior_id", "created_at");

-- CreateIndex
CREATE INDEX "wellbeing_alerts_senior_id_created_at_idx" ON "visits"."wellbeing_alerts"("senior_id", "created_at");

-- CreateIndex
CREATE INDEX "wellbeing_alerts_status_idx" ON "visits"."wellbeing_alerts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "referral_programs_code_key" ON "growth"."referral_programs"("code");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_code_key" ON "growth"."referral_codes"("code");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_owner_id_key" ON "growth"."referral_codes"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "referrals_referred_id_key" ON "growth"."referrals"("referred_id");

-- CreateIndex
CREATE INDEX "referrals_referrer_id_idx" ON "growth"."referrals"("referrer_id");

-- CreateIndex
CREATE INDEX "referral_rewards_beneficiary_id_idx" ON "growth"."referral_rewards"("beneficiary_id");

-- AddForeignKey
ALTER TABLE "visits"."subscriptions" ADD CONSTRAINT "subscriptions_senior_id_fkey" FOREIGN KEY ("senior_id") REFERENCES "care"."senior_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "visits"."plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_senior_id_fkey" FOREIGN KEY ("senior_id") REFERENCES "care"."senior_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_companion_id_fkey" FOREIGN KEY ("companion_id") REFERENCES "care"."companion_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "visits"."subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visit_credits" ADD CONSTRAINT "visit_credits_source_visit_id_fkey" FOREIGN KEY ("source_visit_id") REFERENCES "visits"."visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visit_credits" ADD CONSTRAINT "visit_credits_used_by_visit_id_fkey" FOREIGN KEY ("used_by_visit_id") REFERENCES "visits"."visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visit_reports" ADD CONSTRAINT "visit_reports_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"."visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."wellbeing_checks" ADD CONSTRAINT "wellbeing_checks_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"."visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."wellbeing_alerts" ADD CONSTRAINT "wellbeing_alerts_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "visits"."wellbeing_checks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referral_codes" ADD CONSTRAINT "referral_codes_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referrals" ADD CONSTRAINT "referrals_code_id_fkey" FOREIGN KEY ("code_id") REFERENCES "growth"."referral_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referrals" ADD CONSTRAINT "referrals_referrer_id_fkey" FOREIGN KEY ("referrer_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referrals" ADD CONSTRAINT "referrals_referred_id_fkey" FOREIGN KEY ("referred_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referral_rewards" ADD CONSTRAINT "referral_rewards_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "growth"."referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "growth"."referral_rewards" ADD CONSTRAINT "referral_rewards_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "growth"."referral_programs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Integrity rules Prisma cannot express.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "visits"."wellbeing_checks" ADD CONSTRAINT "wellbeing_checks_scores" CHECK (
  appetite BETWEEN 1 AND 3 AND mood BETWEEN 1 AND 3 AND mobility BETWEEN 1 AND 3
  AND memory BETWEEN 1 AND 3 AND home BETWEEN 1 AND 3 AND meds_stock BETWEEN 1 AND 3);
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_time_order"
  CHECK (scheduled_end > scheduled_start);
ALTER TABLE "visits"."plans" ADD CONSTRAINT "plans_amounts"
  CHECK (price_xof >= 0 AND visits_included >= 0 AND visit_minutes > 0 AND companion_fee_xof >= 0);
ALTER TABLE "growth"."referral_programs" ADD CONSTRAINT "referral_programs_amounts"
  CHECK (commission_percent BETWEEN 0 AND 100 AND referrer_reward_xof >= 0
    AND referred_discount_xof >= 0 AND monthly_cap_per_referrer >= 0 AND hold_days >= 0);
ALTER TABLE "growth"."referral_codes" ADD CONSTRAINT "referral_codes_format"
  CHECK (code ~ '^[A-Z0-9-]{4,24}$');
ALTER TABLE "growth"."referrals" ADD CONSTRAINT "referrals_not_self"
  CHECK (referrer_id IS NULL OR referrer_id <> referred_id);

-- Double booking is refused by the database, even for concurrent requests.
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_companion_no_overlap"
  EXCLUDE USING gist (companion_id WITH =, tsrange(scheduled_start, scheduled_end) WITH &&)
  WHERE (status IN ('PLANNED', 'CONFIRMED', 'IN_PROGRESS'));
ALTER TABLE "visits"."visits" ADD CONSTRAINT "visits_senior_no_overlap"
  EXCLUDE USING gist (senior_id WITH =, tsrange(scheduled_start, scheduled_end) WITH &&)
  WHERE (status IN ('PLANNED', 'CONFIRMED', 'IN_PROGRESS'));
