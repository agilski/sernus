-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "messaging";

-- CreateEnum
CREATE TYPE "messaging"."chat_message_kind" AS ENUM ('text', 'photo', 'status', 'booking_card');

-- CreateTable
CREATE TABLE "messaging"."conversations" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "last_message_at" TIMESTAMPTZ(3),

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messaging"."conversation_members" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "assignment_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL,
    "left_at" TIMESTAMPTZ(3),
    "last_message_id" UUID,

    CONSTRAINT "conversation_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "messaging"."messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "kind" "messaging"."chat_message_kind" NOT NULL,
    "sender_id" UUID,
    "sender_role" TEXT,
    "body" TEXT,
    "media_id" UUID,
    "booking_id" UUID,
    "line" JSONB,
    "source_key" TEXT,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conversations_customer_id_last_message_at_id_idx" ON "messaging"."conversations"("customer_id", "last_message_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "conversations_org_id_last_message_at_id_idx" ON "messaging"."conversations"("org_id", "last_message_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "conversations_customer_id_org_id_key" ON "messaging"."conversations"("customer_id", "org_id");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_members_assignment_id_key" ON "messaging"."conversation_members"("assignment_id");

-- CreateIndex
CREATE INDEX "conversation_members_conversation_id_idx" ON "messaging"."conversation_members"("conversation_id");

-- CreateIndex
CREATE INDEX "conversation_members_booking_id_idx" ON "messaging"."conversation_members"("booking_id");

-- CreateIndex
CREATE INDEX "conversation_members_user_id_idx" ON "messaging"."conversation_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "messages_source_key_key" ON "messaging"."messages"("source_key");

-- CreateIndex
CREATE INDEX "messages_conversation_id_id_idx" ON "messaging"."messages"("conversation_id", "id");

-- AddForeignKey
ALTER TABLE "messaging"."conversation_members" ADD CONSTRAINT "conversation_members_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "messaging"."conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messaging"."messages" ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "messaging"."conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

