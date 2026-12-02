-- Sessions become workspaces. The old tables were empty when this ran.
DROP TABLE "deletion_steps";
DROP TABLE "deletion_receipts";
DROP TABLE "session_resources";
DROP TABLE "sessions";
DROP TYPE "data_source_mode";
DROP TYPE "session_end_reason";
DROP TYPE "session_status";
DROP TYPE "resource_kind";

CREATE TYPE "workspace_status" AS ENUM ('onboarding', 'active', 'deleting', 'deletion_failed');
CREATE TYPE "workspace_end_reason" AS ENUM ('user_request', 'abandoned');
CREATE TYPE "resource_kind" AS ENUM ('cognee_dataset', 'upload', 'checkpoint_thread', 'langfuse_session');

CREATE TABLE "workspaces" (
    "id" UUID NOT NULL,
    "owner_user_id" TEXT,
    "name" TEXT NOT NULL,
    "status" "workspace_status" NOT NULL DEFAULT 'onboarding',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "end_reason" "workspace_end_reason",
    "claimed_at" TIMESTAMPTZ(6),
    "supabase_project_ref" TEXT,
    "notion_workspace_id" TEXT,
    "supabase_db_url_enc" BYTEA,
    "notion_token_enc" BYTEA,
    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "workspaces_owner_user_id_idx" ON "workspaces"("owner_user_id");
CREATE INDEX "workspaces_status_updated_at_idx" ON "workspaces"("status", "updated_at");

CREATE TABLE "workspace_resources" (
    "id" BIGSERIAL NOT NULL,
    "workspace_id" UUID NOT NULL,
    "kind" "resource_kind" NOT NULL,
    "ref" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workspace_resources_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_resources_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "workspace_resources_workspace_id_idx" ON "workspace_resources"("workspace_id");
CREATE UNIQUE INDEX "workspace_resources_workspace_id_kind_ref_key" ON "workspace_resources"("workspace_id", "kind", "ref");

CREATE TABLE "deletion_steps" (
    "workspace_id" UUID NOT NULL,
    "step" TEXT NOT NULL,
    "status" "step_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "deletion_steps_pkey" PRIMARY KEY ("workspace_id", "step"),
    CONSTRAINT "deletion_steps_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "deletion_receipts" (
    "workspace_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6) NOT NULL,
    "end_reason" "workspace_end_reason" NOT NULL,
    "steps" JSONB NOT NULL,
    CONSTRAINT "deletion_receipts_pkey" PRIMARY KEY ("workspace_hash")
);
