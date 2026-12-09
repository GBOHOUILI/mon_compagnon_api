-- AlterTable
ALTER TABLE "care"."companion_profiles" ADD COLUMN     "public_profile" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "visits"."visit_reviews" ADD COLUMN     "publish_consent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "published_at" TIMESTAMP(3),
ADD COLUMN     "published_by" UUID;
