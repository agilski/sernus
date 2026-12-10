-- AlterEnum
ALTER TYPE "identity"."UserKind" ADD VALUE 'admin';

-- CreateTable
CREATE TABLE "platform"."admin_audit_log" (
    "id" UUID NOT NULL,
    "admin_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "details" JSONB,
    "request_id" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_audit_log_at_idx" ON "platform"."admin_audit_log"("at");

-- CreateIndex
CREATE INDEX "admin_audit_log_admin_id_at_idx" ON "platform"."admin_audit_log"("admin_id", "at");


-- The admin log is append-only: entries can't be changed or removed, even by a bug.
CREATE FUNCTION "platform"."admin_audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log is append-only';
END;
$$;

CREATE TRIGGER "admin_audit_log_append_only"
  BEFORE UPDATE OR DELETE ON "platform"."admin_audit_log"
  FOR EACH ROW EXECUTE FUNCTION "platform"."admin_audit_log_append_only"();
