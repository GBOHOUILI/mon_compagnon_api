-- CreateTable
CREATE TABLE "visits"."visit_reviews" (
    "id" UUID NOT NULL,
    "visit_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment_enc" BYTEA,
    "hidden_at" TIMESTAMP(3),
    "hidden_by" UUID,
    "hidden_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visit_reviews_created_at_idx" ON "visits"."visit_reviews"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "visit_reviews_visit_id_author_id_key" ON "visits"."visit_reviews"("visit_id", "author_id");

-- AddForeignKey
ALTER TABLE "visits"."visit_reviews" ADD CONSTRAINT "visit_reviews_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"."visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visits"."visit_reviews" ADD CONSTRAINT "visit_reviews_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A rating is a whole number of stars.
ALTER TABLE "visits"."visit_reviews" ADD CONSTRAINT "visit_reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);
