-- CreateEnum
CREATE TYPE "visits"."AlertOrigin" AS ENUM ('VISIT', 'FAMILY', 'SENIOR');

-- AlterTable
ALTER TABLE "visits"."wellbeing_alerts" ADD COLUMN     "origin" "visits"."AlertOrigin" NOT NULL DEFAULT 'VISIT',
ADD COLUMN     "raised_by" UUID,
ALTER COLUMN "check_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "care"."medication_intakes" (
    "id" UUID NOT NULL,
    "medication_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "time" TEXT NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "medication_intakes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "medication_intakes_day_idx" ON "care"."medication_intakes"("day");

-- CreateIndex
CREATE UNIQUE INDEX "medication_intakes_medication_id_day_time_key" ON "care"."medication_intakes"("medication_id", "day", "time");

-- AddForeignKey
ALTER TABLE "care"."medication_intakes" ADD CONSTRAINT "medication_intakes_medication_id_fkey" FOREIGN KEY ("medication_id") REFERENCES "care"."medications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
