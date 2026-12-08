-- CreateTable
CREATE TABLE "visits"."visit_photos" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visit_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visit_photos_visit_id_idx" ON "visits"."visit_photos"("visit_id");

-- AddForeignKey
ALTER TABLE "visits"."visit_photos" ADD CONSTRAINT "visit_photos_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"."visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

