-- 13.2 Admin fee statements: count rejected proofs, so each rejection reopens the business's Needs action item (a new round).
-- AlterTable
ALTER TABLE "billing"."admin_fee_statements" ADD COLUMN     "proof_rejections" INTEGER NOT NULL DEFAULT 0;

-- Never negative (added by hand)
ALTER TABLE "billing"."admin_fee_statements" ADD CONSTRAINT "admin_fee_statements_proof_rejections_check" CHECK ("proof_rejections" >= 0);
