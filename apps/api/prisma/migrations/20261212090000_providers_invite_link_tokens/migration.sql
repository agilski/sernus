-- Invite link tokens (roadmap 3.6 follow-up): each invite gets a 128-bit link token besides its
-- typed code. Like the code, only its keyed hash (to find it) and a sealed copy are stored.
-- Invites made before this have neither and keep working by code until they expire.

-- AlterTable
ALTER TABLE "providers"."invites" ADD COLUMN     "link_hash" TEXT,
ADD COLUMN     "link_sealed" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "invites_link_hash_key" ON "providers"."invites"("link_hash");

-- Both or neither.
ALTER TABLE "providers"."invites" ADD CONSTRAINT "invites_link_both_or_neither"
  CHECK ((link_hash IS NULL) = (link_sealed IS NULL));
