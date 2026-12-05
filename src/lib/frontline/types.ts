import { z } from 'zod';
import { REQUEST_TYPES } from '@/lib/backoffice/contract';
import type { Decision } from '@/lib/decisions/types';
import type { ImageCheck } from './image-check';

// Shared by the chat routes and the chat screen (no server imports here).

export const MAX_MESSAGE_CHARS = 1000;
export const CASE_TYPES = [
  'inform',
  'qualify',
  'schedule',
  'status',
  'request',
  'problem',
  'hand_over',
] as const;
export type CaseType = (typeof CASE_TYPES)[number];

/** Languages our fixed texts come in; the model itself replies in any language the business allows. */
export const LANGUAGES = ['en', 'de', 'other'] as const;
export type Language = (typeof LANGUAGES)[number];

export const routeSchema = z.object({
  caseType: z.enum(CASE_TYPES),
  needsDecision: z.boolean().describe('the customer wants something done or changed'),
  requestType: z.enum(REQUEST_TYPES).nullable(),
  reference: z.string().nullable().describe('a record code the customer mentions, e.g. NH-10019'),
  wantsPerson: z.boolean().describe('the customer asks for a human'),
  language: z.enum(LANGUAGES).describe("the language of the customer's message"),
  reason: z.string().describe('one short line explaining the routing'),
});
export type Route = z.infer<typeof routeSchema>;

/** A customer of the business the owner can play in the chat. */
export type Persona = { key: string; code: string; label: string };

/** One tool call this turn and the records it read, e.g. `orders:NH-10019`. */
export type ToolUse = { name: string; records: string[]; ok: boolean };

/** What the decision inspector shows for one agent turn. */
export type TurnInspection = {
  route: Route;
  tools: ToolUse[];
  decision: Decision | null;
  requestPageId: string | null;
  /** The promise check rewrote the reply. */
  rewritten: boolean;
  /** What the image check found; the image itself is not kept. */
  image: ImageCheck | null;
};

export const sendMessageSchema = z.object({
  text: z
    .string()
    .trim()
    .max(MAX_MESSAGE_CHARS, `Keep messages under ${MAX_MESSAGE_CHARS} characters.`),
});
export const startChatSchema = z.object({ customerKey: z.string().min(1).max(200) });

// GET  /api/chat/personas                            → { personas: Persona[] }
// POST /api/chat/conversations { customerKey }       → { conversationId }
// GET  /api/chat/conversations/:id/messages?after=   → { messages: ChatMessage[] }
// POST /api/chat/conversations/:id/messages { text } or a form (text, image) → NDJSON:
//   { type: 'text', text } | { type: 'replace', text } | { type: 'error', error }
//   | { type: 'done', message: ChatMessage, inspection: TurnInspection }
