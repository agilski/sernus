-- CreateTable
CREATE TABLE "identity"."email_change_notices" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "old_email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "email_change_notices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_change_notices_user_id_idx" ON "identity"."email_change_notices"("user_id");

-- AddForeignKey
ALTER TABLE "identity"."email_change_notices" ADD CONSTRAINT "email_change_notices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: a sent notice no longer keeps the old address; an unsent one must have it.
ALTER TABLE "identity"."email_change_notices" ADD CONSTRAINT "email_change_notices_sent_check"
  CHECK ((sent_at IS NULL) = (old_email IS NOT NULL));
