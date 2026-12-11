-- CreateEnum
CREATE TYPE "providers"."member_activity_kind" AS ENUM ('joined', 'role_changed', 'removed');

-- CreateTable
CREATE TABLE "providers"."invites" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "role" "providers"."ProviderMemberRole" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "code_sealed" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "used_by" UUID,
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers"."member_activity" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "kind" "providers"."member_activity_kind" NOT NULL,
    "actor_id" UUID,
    "role" "providers"."ProviderMemberRole",
    "previous_role" "providers"."ProviderMemberRole",
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invites_code_hash_key" ON "providers"."invites"("code_hash");

-- CreateIndex
CREATE INDEX "invites_org_id_created_at_idx" ON "providers"."invites"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "member_activity_org_id_member_id_at_idx" ON "providers"."member_activity"("org_id", "member_id", "at");

-- AddForeignKey
ALTER TABLE "providers"."invites" ADD CONSTRAINT "invites_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "providers"."member_activity" ADD CONSTRAINT "member_activity_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "providers"."provider_orgs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written: an invite is for an Admin or an Operator, used by one account, used or revoked (not both).
ALTER TABLE "providers"."invites"
  ADD CONSTRAINT "invites_role_check" CHECK ("role" <> 'owner'),
  ADD CONSTRAINT "invites_used_check" CHECK (("used_at" IS NULL) = ("used_by" IS NULL)),
  ADD CONSTRAINT "invites_closed_once_check" CHECK ("used_at" IS NULL OR "revoked_at" IS NULL),
  ADD CONSTRAINT "invites_expiry_check" CHECK ("expires_at" > "created_at");

-- Hand-written: one active Owner per business (decided 2026-12-11).
CREATE UNIQUE INDEX "provider_members_one_owner_key" ON "providers"."provider_members"("org_id")
  WHERE "role" = 'owner' AND "removed_at" IS NULL;

-- Hand-written: the activity log isn't rewritten (rows only go with their business).
CREATE FUNCTION "providers"."member_activity_no_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'member_activity is append-only';
END;
$$;

CREATE TRIGGER "member_activity_no_update"
  BEFORE UPDATE ON "providers"."member_activity"
  FOR EACH ROW EXECUTE FUNCTION "providers"."member_activity_no_update"();
