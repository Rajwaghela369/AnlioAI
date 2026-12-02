-- CreateTable
CREATE TABLE "workspace_ontologies" (
    "workspace_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "spec" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_ontologies_pkey" PRIMARY KEY ("workspace_id","version")
);

-- CreateTable
CREATE TABLE "memory_records" (
    "workspace_id" UUID NOT NULL,
    "record_key" TEXT NOT NULL,
    "cognee_data_id" UUID NOT NULL,
    "content_hash" TEXT NOT NULL,
    "ontology_version" INTEGER NOT NULL,
    "synced_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memory_records_pkey" PRIMARY KEY ("workspace_id","record_key")
);

-- AddForeignKey
ALTER TABLE "workspace_ontologies" ADD CONSTRAINT "workspace_ontologies_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memory_records" ADD CONSTRAINT "memory_records_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

