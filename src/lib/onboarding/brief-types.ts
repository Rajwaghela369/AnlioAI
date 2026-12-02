import { z } from 'zod';

// Shared by the API routes and the Describe your business screen (no server imports here).

export const MAX_BRIEF_CHARS = 20_000;
export const MAX_PDF_BYTES = 5_000_000;

const line = z.string().trim().min(1).max(300);

export const businessPackSchema = z.object({
  tone: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe('How the agent sounds, e.g. "Warm, clear, no jargon"'),
  greeting: z.string().trim().min(1).max(300).describe('Opening line; may use {first_name}'),
  languages: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
  maySay: z.array(line).max(20).describe('Topics the agent may answer on its own'),
  mustNotSay: z.array(line).max(20).describe('Things the agent must never say or promise'),
});
export type BusinessPack = z.infer<typeof businessPackSchema>;

/** What the AI returns. */
export const briefOutputSchema = z.object({
  summary: z
    .string()
    .trim()
    .min(1)
    .max(1500)
    .describe('Short paragraph: what the business does and for whom'),
  rules: z.array(line).max(30).describe('Business rules as plain sentences'),
  pack: businessPackSchema,
});
export type BriefOutput = z.infer<typeof briefOutputSchema>;

export const briefDraftSchema = briefOutputSchema.extend({
  sourceText: z.string().max(MAX_BRIEF_CHARS),
});
export type BriefDraft = z.infer<typeof briefDraftSchema>;

/** POST /api/onboarding/brief/draft */
export const draftRequestSchema = z.object({
  text: z
    .string()
    .trim()
    .min(80, 'Write a few sentences about your business first.')
    .max(MAX_BRIEF_CHARS, 'That is too long. Keep it under 20,000 characters.'),
});

/** POST /api/onboarding/brief/extract (multipart, field "file") → { text } */
export type ExtractResponse = { text: string };

/** POST /api/onboarding/brief/continue */
export const continueBriefSchema = z.object({ brief: briefDraftSchema });

export type DescribeBusinessView = { draft: BriefDraft | null };
