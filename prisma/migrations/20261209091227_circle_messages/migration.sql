-- CreateTable
CREATE TABLE "care"."messages" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body_enc" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."message_reads" (
    "senior_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "last_read_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "message_reads_pkey" PRIMARY KEY ("senior_id","user_id")
);

-- CreateIndex
CREATE INDEX "messages_senior_id_created_at_idx" ON "care"."messages"("senior_id", "created_at");

-- AddForeignKey
ALTER TABLE "care"."messages" ADD CONSTRAINT "messages_senior_id_fkey" FOREIGN KEY ("senior_id") REFERENCES "care"."senior_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."messages" ADD CONSTRAINT "messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
