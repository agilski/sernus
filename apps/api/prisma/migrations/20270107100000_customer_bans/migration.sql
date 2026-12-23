-- CreateEnum
CREATE TYPE "identity"."customer_sanction_reason" AS ENUM ('abusive_behaviour', 'no_shows', 'paying_outside', 'other');

-- AlterTable
ALTER TABLE "identity"."users" ADD COLUMN     "ban_note" TEXT,
ADD COLUMN     "ban_reason" "identity"."customer_sanction_reason",
ADD COLUMN     "banned_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "identity"."customer_warnings" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "reason" "identity"."customer_sanction_reason" NOT NULL,
    "note" TEXT,
    "admin_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customer_warnings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_warnings_user_id_created_at_idx" ON "identity"."customer_warnings"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "identity"."customer_warnings" ADD CONSTRAINT "customer_warnings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: a ban has its reason, a note only with a ban (1–500 characters), and only customers are banned.
ALTER TABLE "identity"."users" ADD CONSTRAINT "users_ban_check" CHECK (
  ("banned_at" IS NULL) = ("ban_reason" IS NULL)
  AND ("ban_note" IS NULL OR ("banned_at" IS NOT NULL AND char_length("ban_note") BETWEEN 1 AND 500))
  AND ("banned_at" IS NULL OR "kind" = 'customer')
);

ALTER TABLE "identity"."customer_warnings" ADD CONSTRAINT "customer_warnings_note_check"
  CHECK ("note" IS NULL OR char_length("note") BETWEEN 1 AND 500);

-- Hand-written: unconfirmed bookings cancelled because Sernus banned the customer.
ALTER TABLE "booking"."booking_status_history" DROP CONSTRAINT "booking_status_history_reason_code_check";
ALTER TABLE "booking"."booking_status_history" ADD CONSTRAINT "booking_status_history_reason_code_check"
  CHECK ("reason_code" IS NULL OR "reason_code" IN ('changed_plans', 'found_another_provider', 'wrong_details', 'other', 'customer_not_there', 'technician_didnt_come', 'provider_suspended', 'customer_banned'));
