-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "providers";

-- CreateEnum
CREATE TYPE "providers"."ProviderOrgStatus" AS ENUM ('draft', 'in_review', 'changes_requested', 'rejected', 'live', 'suspended');

-- CreateEnum
CREATE TYPE "providers"."ProviderMemberRole" AS ENUM ('owner', 'admin', 'operator');

-- CreateEnum
CREATE TYPE "providers"."ProviderMemberStatus" AS ENUM ('active', 'on_leave');

-- CreateTable
CREATE TABLE "providers"."provider_orgs" (
    "id" UUID NOT NULL,
    "name" TEXT,
    "status" "providers"."ProviderOrgStatus" NOT NULL DEFAULT 'draft',
    "category_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "provider_orgs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers"."provider_members" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "providers"."ProviderMemberRole" NOT NULL,
    "status" "providers"."ProviderMemberStatus" NOT NULL DEFAULT 'active',
    "joined_at" TIMESTAMPTZ(3) NOT NULL,
    "removed_at" TIMESTAMPTZ(3),

    CONSTRAINT "provider_members_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "provider_orgs_category_id_idx" ON "providers"."provider_orgs"("category_id");

-- CreateIndex
CREATE INDEX "provider_members_org_id_idx" ON "providers"."provider_members"("org_id");

-- CreateIndex
CREATE INDEX "provider_members_user_id_idx" ON "providers"."provider_members"("user_id");

-- AddForeignKey
ALTER TABLE "providers"."provider_members" ADD CONSTRAINT "provider_members_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One team per staff account: at most one active (not removed) membership per user.
CREATE UNIQUE INDEX "provider_members_one_active_team_key" ON "providers"."provider_members"("user_id") WHERE "removed_at" IS NULL;
