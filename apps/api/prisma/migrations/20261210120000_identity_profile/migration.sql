-- CreateEnum
CREATE TYPE "identity"."PushPlatform" AS ENUM ('android', 'ios');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "identity"."SessionEndReason" ADD VALUE 'password_changed';
ALTER TYPE "identity"."SessionEndReason" ADD VALUE 'phone_changed';
ALTER TYPE "identity"."SessionEndReason" ADD VALUE 'account_deleted';

-- AlterTable
ALTER TABLE "identity"."users" ADD COLUMN     "deleted_at" TIMESTAMPTZ(3),
ADD COLUMN     "pending_email" TEXT,
ALTER COLUMN "phone" DROP NOT NULL,
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "identity"."saved_addresses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "is_default" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saved_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."push_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" "identity"."PushPlatform" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "push_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "saved_addresses_user_id_idx" ON "identity"."saved_addresses"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_session_id_key" ON "identity"."push_tokens"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "push_tokens_token_key" ON "identity"."push_tokens"("token");

-- CreateIndex
CREATE INDEX "push_tokens_user_id_idx" ON "identity"."push_tokens"("user_id");

-- AddForeignKey
ALTER TABLE "identity"."saved_addresses" ADD CONSTRAINT "saved_addresses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."push_tokens" ADD CONSTRAINT "push_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."push_tokens" ADD CONSTRAINT "push_tokens_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "identity"."sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One default address per customer (CA-16); Prisma can't express partial indexes.
CREATE UNIQUE INDEX "saved_addresses_one_default_key" ON "identity"."saved_addresses"("user_id") WHERE "is_default";
