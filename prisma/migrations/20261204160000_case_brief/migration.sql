ALTER TABLE "agent_events" ADD COLUMN "facts" JSONB,
ADD COLUMN "briefed_at" TIMESTAMPTZ(6);
