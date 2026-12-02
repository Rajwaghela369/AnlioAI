import { z } from 'zod';

// Shared by the API routes and the Connect Supabase screen (no server imports here).

export const columnFlagSchema = z.enum(['normal', 'personal', 'sensitive']);
export type ColumnFlag = z.infer<typeof columnFlagSchema>;

export const supabaseDraftSchema = z.object({
  projectRef: z.string(),
  host: z.string(),
  connectedAt: z.string(),
  tables: z.array(
    z.object({
      name: z.string(),
      comment: z.string().nullable(),
      rowEstimate: z.number(),
      columns: z.array(
        z.object({
          name: z.string(),
          dataType: z.string(),
          flag: columnFlagSchema,
        }),
      ),
    }),
  ),
  /** Non-blocking notes, e.g. a table that looks empty to the read-only user. */
  warnings: z.array(z.string()),
});
export type SupabaseDraft = z.infer<typeof supabaseDraftSchema>;

/** POST /api/onboarding/supabase */
export const connectRequestSchema = z.object({
  connectionString: z.string().trim().min(1, 'Paste the connection string'),
});

/** POST /api/onboarding/supabase/continue — flags keyed by "table.column". */
export const continueRequestSchema = z.object({
  flags: z.record(z.string(), columnFlagSchema),
});

/** Every API error body. */
export type ApiError = { error: string };

/** What the step page passes to the screen. */
export type ConnectSupabaseView = {
  /** The read-only SQL script, with a freshly generated password filled in. */
  script: string;
  password: string;
  draft: SupabaseDraft | null;
};
