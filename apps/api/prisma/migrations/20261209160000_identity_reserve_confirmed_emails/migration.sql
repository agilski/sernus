-- An email is reserved only once its owner confirms it (security review: an unconfirmed email
-- must not let anyone block its owner from signing up). Replaces the index on active accounts.
DROP INDEX "identity"."users_active_email_key";

CREATE UNIQUE INDEX "users_confirmed_email_key" ON "identity"."users"("kind", "email") WHERE "email_confirmed_at" IS NOT NULL;
