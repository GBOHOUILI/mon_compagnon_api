-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "care";

-- CreateEnum
CREATE TYPE "care"."ShareMode" AS ENUM ('EQUAL', 'FIXED', 'FREE');

-- CreateEnum
CREATE TYPE "care"."CircleRole" AS ENUM ('HOLDER', 'MEMBER', 'SENIOR');

-- CreateEnum
CREATE TYPE "care"."MemberStatus" AS ENUM ('INVITED', 'ACTIVE', 'LEFT');

-- CreateEnum
CREATE TYPE "care"."VerificationStatus" AS ENUM ('INCOMPLETE', 'PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "care"."DocumentType" AS ENUM ('ID_CARD', 'PROOF_OF_ADDRESS', 'CRIMINAL_RECORD', 'CV', 'REFERENCE', 'PHOTO');

-- CreateEnum
CREATE TYPE "care"."DocumentStatus" AS ENUM ('RECEIVED', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "care"."senior_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "birth_year" INTEGER,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "address_enc" BYTEA,
    "language" TEXT NOT NULL DEFAULT 'fr',
    "interests" TEXT,
    "allergies_enc" BYTEA,
    "notes_enc" BYTEA,
    "emergency_name" TEXT,
    "emergency_phone" TEXT,
    "monthly_spend_cap_xof" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "senior_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."care_circles" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "holder_id" UUID NOT NULL,
    "share_mode" "care"."ShareMode" NOT NULL DEFAULT 'EQUAL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "care_circles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."circle_members" (
    "id" UUID NOT NULL,
    "circle_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "care"."CircleRole" NOT NULL,
    "status" "care"."MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "fixed_share_xof" INTEGER,
    "can_see_wellbeing" BOOLEAN NOT NULL DEFAULT true,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "circle_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."circle_invitations" (
    "id" UUID NOT NULL,
    "circle_id" UUID NOT NULL,
    "invited_by" UUID NOT NULL,
    "role" "care"."CircleRole" NOT NULL,
    "contact" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "accepted_by" UUID,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "circle_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."companion_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "languages" TEXT[],
    "bio" TEXT,
    "momo_number_enc" BYTEA,
    "momo_operator" TEXT,
    "verification_status" "care"."VerificationStatus" NOT NULL DEFAULT 'INCOMPLETE',
    "verified_at" TIMESTAMP(3),
    "verified_by" UUID,
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "companion_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."verification_documents" (
    "id" UUID NOT NULL,
    "companion_id" UUID NOT NULL,
    "type" "care"."DocumentType" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "care"."DocumentStatus" NOT NULL DEFAULT 'RECEIVED',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."availability_slots" (
    "id" UUID NOT NULL,
    "companion_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_min" INTEGER NOT NULL,
    "end_min" INTEGER NOT NULL,

    CONSTRAINT "availability_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "care"."medications" (
    "id" UUID NOT NULL,
    "senior_id" UUID NOT NULL,
    "name_enc" BYTEA NOT NULL,
    "instructions_enc" BYTEA,
    "times" TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "medications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "senior_profiles_user_id_key" ON "care"."senior_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "care_circles_senior_id_key" ON "care"."care_circles"("senior_id");

-- CreateIndex
CREATE INDEX "circle_members_user_id_idx" ON "care"."circle_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "circle_members_circle_id_user_id_key" ON "care"."circle_members"("circle_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "circle_invitations_token_hash_key" ON "care"."circle_invitations"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "companion_profiles_user_id_key" ON "care"."companion_profiles"("user_id");

-- CreateIndex
CREATE INDEX "verification_documents_companion_id_idx" ON "care"."verification_documents"("companion_id");

-- CreateIndex
CREATE INDEX "availability_slots_companion_id_idx" ON "care"."availability_slots"("companion_id");

-- CreateIndex
CREATE INDEX "medications_senior_id_idx" ON "care"."medications"("senior_id");

-- AddForeignKey
ALTER TABLE "care"."senior_profiles" ADD CONSTRAINT "senior_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."care_circles" ADD CONSTRAINT "care_circles_senior_id_fkey" FOREIGN KEY ("senior_id") REFERENCES "care"."senior_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."circle_members" ADD CONSTRAINT "circle_members_circle_id_fkey" FOREIGN KEY ("circle_id") REFERENCES "care"."care_circles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."circle_members" ADD CONSTRAINT "circle_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."circle_invitations" ADD CONSTRAINT "circle_invitations_circle_id_fkey" FOREIGN KEY ("circle_id") REFERENCES "care"."care_circles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."companion_profiles" ADD CONSTRAINT "companion_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."verification_documents" ADD CONSTRAINT "verification_documents_companion_id_fkey" FOREIGN KEY ("companion_id") REFERENCES "care"."companion_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."availability_slots" ADD CONSTRAINT "availability_slots_companion_id_fkey" FOREIGN KEY ("companion_id") REFERENCES "care"."companion_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "care"."medications" ADD CONSTRAINT "medications_senior_id_fkey" FOREIGN KEY ("senior_id") REFERENCES "care"."senior_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrity rules Prisma cannot express.
ALTER TABLE "care"."availability_slots" ADD CONSTRAINT "availability_slots_range"
  CHECK (weekday BETWEEN 1 AND 7 AND start_min >= 0 AND end_min <= 1440 AND start_min < end_min);
ALTER TABLE "care"."senior_profiles" ADD CONSTRAINT "senior_profiles_spend_cap"
  CHECK (monthly_spend_cap_xof >= 0);
