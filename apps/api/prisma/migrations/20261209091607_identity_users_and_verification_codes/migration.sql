-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "identity";

-- CreateEnum
CREATE TYPE "identity"."UserKind" AS ENUM ('customer', 'staff');

-- CreateEnum
CREATE TYPE "identity"."VerificationChannel" AS ENUM ('whatsapp', 'sms');

-- CreateEnum
CREATE TYPE "identity"."VerificationPurpose" AS ENUM ('sign_up', 'change_phone');

-- CreateTable
CREATE TABLE "identity"."users" (
    "id" UUID NOT NULL,
    "kind" "identity"."UserKind" NOT NULL,
    "phone" TEXT NOT NULL,
    "phone_verified_at" TIMESTAMPTZ(3),
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "email_confirmed_at" TIMESTAMPTZ(3),
    "password_hash" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "terms_accepted_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."verification_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "identity"."VerificationPurpose" NOT NULL,
    "phone" TEXT NOT NULL,
    "channel" "identity"."VerificationChannel" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "verification_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_kind_phone_key" ON "identity"."users"("kind", "phone");

-- CreateIndex
CREATE INDEX "verification_codes_user_id_purpose_created_at_idx" ON "identity"."verification_codes"("user_id", "purpose", "created_at");

-- AddForeignKey
ALTER TABLE "identity"."verification_codes" ADD CONSTRAINT "verification_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added: an email belongs to one active (phone-verified) account per kind. Unverified
-- sign-ups may share it until one of them verifies (forgot password finds the account by email).
CREATE UNIQUE INDEX "users_active_email_key" ON "identity"."users"("kind", "email") WHERE "phone_verified_at" IS NOT NULL;
