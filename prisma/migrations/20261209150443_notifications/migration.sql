-- CreateEnum
CREATE TYPE "ops"."NotificationKind" AS ENUM ('MESSAGE', 'WELLBEING_ALERT', 'URGENT', 'REPORT_READY', 'VISIT_REQUESTED', 'VISIT_ACCEPTED', 'VISIT_DECLINED', 'VISIT_CANCELLED', 'VERIFICATION_PENDING');

-- CreateTable
CREATE TABLE "ops"."notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "ops"."NotificationKind" NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "senior_id" UUID,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "ops"."notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "ops"."notifications"("created_at");

-- AddForeignKey
ALTER TABLE "ops"."notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
