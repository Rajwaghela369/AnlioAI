import { z } from 'zod';

// Shared by the API routes and the Connect Notion screen (no server imports here).

export const connectNotionSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(
      /^(ntn_|secret_)\S{20,}$/,
      'Paste your Notion integration secret (it starts with ntn_).',
    ),
  pageUrl: z.string().trim().min(1, 'Paste the link to the page you shared.').max(500),
});

export type NotionDraft = {
  workspaceName: string;
  pageId: string;
  pageTitle: string;
  pageUrl: string;
  connectedAt: string;
};

/** POST /api/onboarding/notion { token, pageUrl } → NotionDraft, or { error } (400 bad key/page, 502 Notion down). */
/** POST /api/onboarding/notion/continue → { next } (409 when not connected). */

export type ConnectNotionView = { draft: NotionDraft | null };
