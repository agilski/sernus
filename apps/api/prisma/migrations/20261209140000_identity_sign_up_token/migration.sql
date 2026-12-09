-- AlterTable: the hash of the current sign-up attempt's secret token (null once verified).
ALTER TABLE "identity"."users" ADD COLUMN "sign_up_token_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "users_sign_up_token_hash_key" ON "identity"."users"("sign_up_token_hash");
