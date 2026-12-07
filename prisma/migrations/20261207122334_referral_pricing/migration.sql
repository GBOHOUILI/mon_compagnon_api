-- AlterEnum
ALTER TYPE "growth"."QualifyRule" ADD VALUE 'FIRST_PAYMENT';

-- AlterTable
ALTER TABLE "growth"."referral_programs" ADD COLUMN     "referred_discount_percent" INTEGER NOT NULL DEFAULT 0;

