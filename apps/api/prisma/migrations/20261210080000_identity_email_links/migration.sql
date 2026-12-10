-- CreateEnum
CREATE TYPE "identity"."EmailLinkPurpose" AS ENUM ('confirm_email', 'reset_password');

-- AlterEnum
ALTER TYPE "identity"."SessionEndReason" ADD VALUE 'password_reset';

-- CreateTable
CREATE TABLE "identity"."email_links" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "identity"."EmailLinkPurpose" NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "event_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3),
    "used_at" TIMESTAMPTZ(3),

    CONSTRAINT "email_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_links_token_hash_key" ON "identity"."email_links"("token_hash");

-- CreateIndex
CREATE INDEX "email_links_user_id_purpose_created_at_idx" ON "identity"."email_links"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "email_links_event_id_idx" ON "identity"."email_links"("event_id");

-- AddForeignKey
ALTER TABLE "identity"."email_links" ADD CONSTRAINT "email_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

