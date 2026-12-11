-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "media";

-- CreateEnum
CREATE TYPE "media"."MediaPurpose" AS ENUM ('ktp', 'profile_photo', 'provider_photo', 'qris_code', 'payment_proof', 'work_evidence', 'chat_photo', 'brief_file');

-- CreateEnum
CREATE TYPE "media"."MediaStatus" AS ENUM ('pending', 'processing', 'ready', 'rejected');

-- CreateTable
CREATE TABLE "media"."files" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "purpose" "media"."MediaPurpose" NOT NULL,
    "status" "media"."MediaStatus" NOT NULL,
    "content_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "object_key" TEXT NOT NULL,
    "thumbnail_key" TEXT,
    "subject_type" TEXT,
    "subject_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3),
    "ready_at" TIMESTAMPTZ(3),

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "files_owner_id_idx" ON "media"."files"("owner_id");

-- CreateIndex
CREATE INDEX "files_subject_type_subject_id_idx" ON "media"."files"("subject_type", "subject_id");

-- CreateIndex
CREATE INDEX "files_status_created_at_idx" ON "media"."files"("status", "created_at");


-- A subject is a type and an id together; sizes are real (not modelled in Prisma).
ALTER TABLE "media"."files"
  ADD CONSTRAINT "files_subject_check" CHECK (("subject_type" IS NULL) = ("subject_id" IS NULL)),
  ADD CONSTRAINT "files_size_check" CHECK ("size" > 0);
