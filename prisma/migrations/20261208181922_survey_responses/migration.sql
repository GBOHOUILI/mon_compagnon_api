-- CreateTable
CREATE TABLE "growth"."survey_responses" (
    "id" UUID NOT NULL,
    "profile" TEXT NOT NULL,
    "city" TEXT,
    "relative" TEXT,
    "interest" INTEGER NOT NULL,
    "features" TEXT[],
    "budget" TEXT,
    "payments" TEXT[],
    "blockers" TEXT,
    "expectations" TEXT,
    "wants_to_join" BOOLEAN NOT NULL DEFAULT false,
    "contact" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "survey_responses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "survey_responses_created_at_idx" ON "growth"."survey_responses"("created_at");
