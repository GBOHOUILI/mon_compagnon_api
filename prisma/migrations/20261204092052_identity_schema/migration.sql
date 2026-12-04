-- Move the existing tables (and their enums) instead of recreating them, so data is kept.
CREATE SCHEMA IF NOT EXISTS "identity";
CREATE SCHEMA IF NOT EXISTS "ops";

ALTER TYPE "public"."Role" SET SCHEMA "identity";
ALTER TYPE "public"."UserStatus" SET SCHEMA "identity";
ALTER TABLE "public"."users" SET SCHEMA "identity";
ALTER TABLE "public"."refresh_tokens" SET SCHEMA "identity";
