-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('active', 'deleting', 'deleted', 'deletion_failed');

-- CreateEnum
CREATE TYPE "session_end_reason" AS ENUM ('user_request', 'expired');

-- CreateEnum
CREATE TYPE "data_source_mode" AS ENUM ('notion', 'supabase');

-- CreateEnum
CREATE TYPE "resource_kind" AS ENUM ('notion_page', 'notion_database', 'cognee_dataset', 'upload', 'checkpoint_thread', 'langfuse_session');

-- CreateEnum
CREATE TYPE "step_status" AS ENUM ('pending', 'done', 'skipped', 'failed');

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "status" "session_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now() + interval '7 days',
    "end_reason" "session_end_reason",
    "data_source" "data_source_mode",
    "notion_workspace_id" TEXT,
    "supabase_project_ref" TEXT,
    "gemini_key_enc" BYTEA,
    "notion_token_enc" BYTEA,
    "supabase_key_enc" BYTEA,
    "delete_notion_pages" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_resources" (
    "id" BIGSERIAL NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" "resource_kind" NOT NULL,
    "ref" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deletion_steps" (
    "session_id" UUID NOT NULL,
    "step" TEXT NOT NULL,
    "status" "step_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deletion_steps_pkey" PRIMARY KEY ("session_id","step")
);

-- CreateTable
CREATE TABLE "deletion_receipts" (
    "session_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6) NOT NULL,
    "end_reason" "session_end_reason" NOT NULL,
    "steps" JSONB NOT NULL,

    CONSTRAINT "deletion_receipts_pkey" PRIMARY KEY ("session_hash")
);

-- CreateIndex
CREATE INDEX "sessions_status_expires_at_idx" ON "sessions"("status", "expires_at");

-- CreateIndex
CREATE INDEX "session_resources_session_id_idx" ON "session_resources"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "session_resources_session_id_kind_ref_key" ON "session_resources"("session_id", "kind", "ref");

-- AddForeignKey
ALTER TABLE "session_resources" ADD CONSTRAINT "session_resources_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deletion_steps" ADD CONSTRAINT "deletion_steps_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
