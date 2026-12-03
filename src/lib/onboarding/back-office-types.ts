import { z } from 'zod';
import { CONTRACT_KEYS, REQUEST_TYPES, type ContractKey } from '@/lib/backoffice/contract';

// Shared by the API routes and the Set up back office screen (no server imports here).

export const MAX_STAFF = 20;

/** A database found inside the shared page. Field names and options only, never rows. */
export type DatabaseInfo = {
  id: string;
  dataSourceId: string;
  title: string;
  url: string;
  fields: { name: string; type: string; options?: string[] }[];
};

/** The owner's choice for one contract part: their database (or null = create ours) and field picks. */
export const mappingChoiceSchema = z.object({
  databaseId: z.string().nullable(),
  fields: z.record(z.string(), z.string().nullable()),
  statuses: z.record(z.string(), z.string().nullable()),
});
export type MappingChoice = z.infer<typeof mappingChoiceSchema>;
export type MappingChoices = Record<ContractKey, MappingChoice>;

export const applySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('create') }),
  z.object({
    mode: z.literal('map'),
    choices: z.object(
      Object.fromEntries(CONTRACT_KEYS.map((k) => [k, mappingChoiceSchema])) as Record<
        ContractKey,
        typeof mappingChoiceSchema
      >,
    ),
    addMissing: z.boolean(),
  }),
]);
export type ApplyInput = z.infer<typeof applySchema>;

export const staffSchema = z.object({
  name: z.string().trim().min(1, 'Each person needs a name.').max(100),
  email: z.email('Check the email addresses.').max(200),
  role: z.string().trim().max(100),
  handles: z.array(z.enum(REQUEST_TYPES)).max(REQUEST_TYPES.length),
  backup: z.string().trim().max(100),
});
export type StaffMember = z.infer<typeof staffSchema>;

export const teamSchema = z.object({
  staff: z.array(staffSchema).min(1, 'Add at least one person.').max(MAX_STAFF),
  rules: z.array(z.string().trim().min(1).max(300)).max(30),
});
export type TeamInput = z.infer<typeof teamSchema>;

/** Where one contract part lives in their Notion and which of their fields hold ours. */
export type DbMapping = {
  databaseId: string;
  dataSourceId: string;
  title: string;
  url: string;
  /** True when we created it (so "start over" may trash it). */
  created: boolean;
  fields: Record<string, { name: string; type: string } | null>;
  /** Our status → their option name (requests only). */
  statuses: Record<string, string>;
};

export type BackOfficeDraft = {
  mode: 'created' | 'mapped';
  mapping: Record<ContractKey, DbMapping>;
  reportsPageId: string;
  reportsUrl: string;
  savedAt: string;
  /** Counts and Notion row IDs only; names and emails live in their Notion, not here. */
  team?: { staff: number; rules: number; pageIds: string[]; savedAt: string };
};

export type SetUpBackOfficeView = {
  notion: { workspaceName: string; pageTitle: string; pageUrl: string } | null;
  draft: BackOfficeDraft | null;
  /** Rule sentences from step 2, offered for Decision Rules. */
  rules: string[];
};

// POST /api/onboarding/back-office/discover → { databases: DatabaseInfo[] }
// POST /api/onboarding/back-office/suggest  → { choices: MappingChoices }   (one small AI call)
// POST /api/onboarding/back-office/apply    ApplyInput → BackOfficeDraft
// POST /api/onboarding/back-office/team     TeamInput  → BackOfficeDraft
// POST /api/onboarding/back-office/continue → { next }
// Errors: { error } with 400 bad input, 409 wrong order / page no longer shared, 502 Notion or AI down.
