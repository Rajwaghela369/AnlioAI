-- AlterTable
ALTER TABLE "agent_events" ADD COLUMN     "message_id" BIGINT;

-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "feedback" TEXT,
ADD COLUMN     "feedback_note" TEXT,
ADD COLUMN     "feedback_reason" TEXT;

-- CreateTable
CREATE TABLE "signals" (
    "id" BIGSERIAL NOT NULL,
    "workspace_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "case_type" TEXT,
    "conversation_id" UUID,
    "message_id" BIGINT,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "signals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "signals_workspace_id_created_at_idx" ON "signals"("workspace_id", "created_at");

-- AddForeignKey
ALTER TABLE "signals" ADD CONSTRAINT "signals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

