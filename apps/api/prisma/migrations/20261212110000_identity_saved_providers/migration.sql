-- A customer's saved providers (the heart). org_id is a providers.provider_orgs id: no foreign key
-- across schemas; the providers module checks the provider is live when it is saved and lists only live ones.
CREATE TABLE "identity"."saved_providers" (
    "user_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "saved_providers_pkey" PRIMARY KEY ("user_id","org_id")
);

CREATE INDEX "saved_providers_user_id_created_at_idx" ON "identity"."saved_providers"("user_id", "created_at");

ALTER TABLE "identity"."saved_providers" ADD CONSTRAINT "saved_providers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "identity"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
