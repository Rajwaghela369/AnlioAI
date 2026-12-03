-- Each business connects its own Cognee Cloud; stored encrypted like the other credentials.
ALTER TABLE "workspaces" ADD COLUMN "cognee_connection_enc" BYTEA;
