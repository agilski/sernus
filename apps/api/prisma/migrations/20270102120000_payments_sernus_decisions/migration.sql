-- 13.1 Reports and disputes (decided 2026-12-22): Sernus voids or confirms a cash payment reported as not received; the reported reason stays on it as history.
ALTER TABLE "billing"."payments" DROP CONSTRAINT "payments_state_check";

-- A payment's shape follows its method and status (added by hand)
ALTER TABLE "billing"."payments" ADD CONSTRAINT "payments_state_check" CHECK (
  "amount" > 0
  AND ("method" = 'cash') = ("proof_media_id" IS NULL)
  AND ("status" = 'pending') = ("decided_at" IS NULL)
  AND ("decided_at" IS NULL) = ("decided_by" IS NULL)
  AND ("status" = 'rejected') = ("reject_reason" IS NOT NULL)
  AND ("status" <> 'not_received' OR "cash_not_received_reason" IS NOT NULL)
  AND ("cash_not_received_reason" IS NULL OR "status" IN ('not_received', 'voided', 'confirmed'))
  AND ("status" <> 'not_received' OR "method" = 'cash')
  AND ("status" <> 'rejected' OR "method" <> 'cash')
);
