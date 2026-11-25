-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "claimed_at" TIMESTAMPTZ(6),
ALTER COLUMN "expires_at" SET DEFAULT now() + interval '7 days';
