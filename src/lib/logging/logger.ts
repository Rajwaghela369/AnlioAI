import { getEnv } from '@/lib/config/env';

/**
 * Server logging for Phase 1.
 *
 * Rule from the plan: server logs carry no message text, no keys and no tokens.
 * This logger enforces it structurally — it takes a short event name plus a
 * flat field object, and every field value is scrubbed before it is written.
 * Conversation content never goes here; it belongs in Langfuse traces, where it
 * is redacted by the Phase 2 PII module.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 } as const;
export type Level = keyof typeof LEVELS;

/** Field names whose values are never printed, matched case-insensitively. */
const FORBIDDEN_KEYS = [
  'key',
  'token',
  'secret',
  'password',
  'authorization',
  'cookie',
  'credential',
  'apikey',
  'message',
  'messages',
  'content',
  'text',
  'prompt',
  'completion',
  'body',
  'email',
  'phone',
  'name',
  'address',
];

/** Value shapes that look like credentials even under an innocent field name. */
const SECRET_VALUE_PATTERNS = [
  /\bAIza[0-9A-Za-z_-]{10,}\b/, // Google API key
  /\b(sk|pk)-lf-[0-9a-f-]{8,}\b/i, // Langfuse key
  /\b(secret_|ntn_)[0-9A-Za-z]{20,}\b/, // Notion token
  /\beyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\b/, // JWT
  /\bpostgres(?:ql)?:\/\/\S+\b/i, // connection string
];

export type Fields = Record<string, unknown>;

function scrubValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    if (SECRET_VALUE_PATTERNS.some((re) => re.test(value))) return '[redacted]';
    // Long free text is almost always message content; keep only its size.
    if (value.length > 120) return `[text:${value.length}chars]`;
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();

  if (value instanceof Error) {
    return { name: value.name, message: scrubValue(value.message, depth + 1) };
  }

  if (depth >= 2) return '[omitted]';

  if (Array.isArray(value)) {
    return value.slice(0, 10).map((v) => scrubValue(v, depth + 1));
  }

  if (typeof value === 'object') {
    return scrub(value as Fields, depth + 1);
  }

  return '[omitted]';
}

function scrub(fields: Fields, depth = 0): Fields {
  const out: Fields = {};

  for (const [key, value] of Object.entries(fields)) {
    const lower = key.toLowerCase();
    if (FORBIDDEN_KEYS.some((f) => lower === f || lower.endsWith(`_${f}`) || lower.includes(f))) {
      out[key] = '[redacted]';
      continue;
    }
    out[key] = scrubValue(value, depth);
  }

  return out;
}

function enabled(level: Level): boolean {
  const configured = safeLevel();
  return LEVELS[level] >= LEVELS[configured];
}

function safeLevel(): Level {
  try {
    return getEnv().LOG_LEVEL;
  } catch {
    // Env not loaded yet (e.g. a failure while validating it) — log everything.
    return 'debug';
  }
}

function write(level: Level, event: string, fields: Fields = {}): void {
  if (!enabled(level)) return;

  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...scrub(fields),
  });

  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (event: string, fields?: Fields) => write('debug', event, fields),
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields) => write('warn', event, fields),
  error: (event: string, fields?: Fields) => write('error', event, fields),
  /** Exposed for the log-hygiene test. */
  scrub,
};
