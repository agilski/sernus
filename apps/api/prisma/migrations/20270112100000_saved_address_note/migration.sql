-- A note for the provider on a saved address (C08 Add address, decided 2027-01-31); null when none.
ALTER TABLE "identity"."saved_addresses" ADD COLUMN "note" TEXT;
