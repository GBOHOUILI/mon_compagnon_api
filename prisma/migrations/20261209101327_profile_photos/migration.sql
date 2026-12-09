-- AlterTable
ALTER TABLE "care"."senior_profiles" ADD COLUMN     "photo_key" TEXT,
ADD COLUMN     "photo_updated_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "identity"."users" ADD COLUMN     "photo_key" TEXT,
ADD COLUMN     "photo_updated_at" TIMESTAMP(3);
