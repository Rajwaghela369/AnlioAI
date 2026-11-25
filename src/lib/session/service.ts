import { createHash } from 'node:crypto';
import { getDb } from '@/lib/db/client';
import { decryptSecret, encryptSecret, secretAad } from '@/lib/crypto/secrets';
import { logger } from '@/lib/logging/logger';
import type { DataSourceMode, ResourceKind, Session } from '@/generated/prisma/client';

/**
 * The session service.
 *
 * A session is the MVP's unit of isolation and its unit of erasure. It owns the
 * visitor's credentials, and everything created in its name is registered
 * against it so the deletion job can find it again. There are no accounts: a
 * session expires after seven days, and the visitor can delete it at any time.
 *
 * Credentials are encrypted here and never leave this module in plaintext
 * except through `getCredential`, which callers use at the moment of the call.
 */

export type CredentialField = 'gemini_key' | 'notion_token' | 'supabase_key';

const CREDENTIAL_COLUMN = {
  gemini_key: 'geminiKeyEnc',
  notion_token: 'notionTokenEnc',
  supabase_key: 'supabaseKeyEnc',
} as const satisfies Record<CredentialField, keyof Session>;

/** Thrown when a session cannot be used: unknown, expired, or being deleted. */
export class SessionUnavailableError extends Error {
  constructor(
    readonly sessionId: string,
    readonly reason: 'not_found' | 'expired' | 'deleting' | 'deleted' | 'deletion_failed',
  ) {
    super(`Session is unavailable: ${reason}`);
    this.name = 'SessionUnavailableError';
  }
}

export type CreateSessionInput = {
  dataSource: DataSourceMode;
  geminiKey: string;
  notionToken?: string;
  supabaseKey?: string;
  notionWorkspaceId?: string;
  supabaseProjectRef?: string;
  /** Whether deletion should also remove pages created in the visitor's Notion. */
  deleteNotionPages?: boolean;
};

/**
 * Creates a session and stores its credentials encrypted.
 *
 * The row is inserted first, because the encryption binds each credential to
 * the session ID — the ID has to exist before anything can be encrypted for it.
 * Both happen in one transaction, so a session never exists with half its
 * credentials written.
 */
export async function createSession(input: CreateSessionInput): Promise<Session> {
  const db = getDb();

  const session = await db.$transaction(async (tx) => {
    const created = await tx.session.create({
      data: {
        dataSource: input.dataSource,
        notionWorkspaceId: input.notionWorkspaceId,
        supabaseProjectRef: input.supabaseProjectRef,
        deleteNotionPages: input.deleteNotionPages ?? false,
      },
    });

    return tx.session.update({
      where: { id: created.id },
      data: {
        geminiKeyEnc: seal(created.id, 'gemini_key', input.geminiKey),
        notionTokenEnc: seal(created.id, 'notion_token', input.notionToken),
        supabaseKeyEnc: seal(created.id, 'supabase_key', input.supabaseKey),
      },
    });
  });

  logger.info('session.created', {
    session_id: session.id,
    data_source: session.dataSource,
    expires_at: session.expiresAt,
  });

  return session;
}

/** Prisma's `Bytes` wants a plain Uint8Array, so the Buffer is copied into one. */
function seal(
  sessionId: string,
  field: CredentialField,
  value?: string,
): Uint8Array<ArrayBuffer> | undefined {
  if (value === undefined) return undefined;
  const sealed = encryptSecret(value, secretAad(sessionId, field));
  const copy = new Uint8Array(new ArrayBuffer(sealed.length));
  copy.set(sealed);
  return copy;
}

/** Reads a session without judging whether it may be used. */
export async function getSession(sessionId: string): Promise<Session | null> {
  return getDb().session.findUnique({ where: { id: sessionId } });
}

/**
 * The gate every request goes through.
 *
 * Once a session is `deleting`, every request carrying it is rejected — the
 * plan's rule, and the reason deletion can promise that nothing was written
 * after erasure began. An `active` session past its expiry is also refused,
 * before the hourly sweeper has got to it.
 */
export async function requireUsableSession(sessionId: string): Promise<Session> {
  const session = await getSession(sessionId);

  if (!session) throw new SessionUnavailableError(sessionId, 'not_found');

  if (session.status !== 'active') {
    throw new SessionUnavailableError(sessionId, session.status);
  }

  if (session.expiresAt.getTime() <= Date.now()) {
    throw new SessionUnavailableError(sessionId, 'expired');
  }

  return session;
}

/**
 * Decrypts one credential, for use at the moment of the call.
 *
 * Callers do not hold the result: pass it straight to the client that needs it
 * (`clientForKey` for Gemini, the Notion or Supabase client otherwise).
 */
export async function getCredential(
  sessionId: string,
  field: CredentialField,
): Promise<string | null> {
  const session = await requireUsableSession(sessionId);
  const stored = session[CREDENTIAL_COLUMN[field]] as Uint8Array | null;

  if (!stored) return null;
  return decryptSecret(Buffer.from(stored), secretAad(sessionId, field));
}

/**
 * Registers a resource created for a session.
 *
 * Call this at creation time, in the same flow that creates the thing. A
 * resource that is not registered cannot be deleted later, so this is what
 * makes the deletion receipt's promise true. Repeating a registration is
 * harmless.
 */
export async function registerResource(
  sessionId: string,
  kind: ResourceKind,
  ref: string,
): Promise<void> {
  await getDb().sessionResource.upsert({
    where: { sessionId_kind_ref: { sessionId, kind, ref } },
    create: { sessionId, kind, ref },
    update: {},
  });

  logger.info('session.resource_registered', { session_id: sessionId, kind });
}

export async function listResources(sessionId: string) {
  return getDb().sessionResource.findMany({
    where: { sessionId },
    orderBy: { id: 'asc' },
  });
}

/**
 * Marks a session for deletion. From this moment every request with this
 * session is rejected; the deletion job (step 3) does the actual work.
 *
 * Idempotent: asking twice is not an error, and a session already being
 * deleted keeps its original reason.
 */
export async function requestDeletion(
  sessionId: string,
  endReason: 'user_request' | 'expired',
): Promise<Session> {
  const db = getDb();

  const updated = await db.session.updateMany({
    where: { id: sessionId, status: 'active' },
    data: { status: 'deleting', endReason },
  });

  const session = await getSession(sessionId);
  if (!session) throw new SessionUnavailableError(sessionId, 'not_found');

  if (updated.count > 0) {
    logger.info('session.deletion_requested', { session_id: sessionId, end_reason: endReason });
  }

  return session;
}

/** Sessions whose time is up, for the hourly sweeper to pick up (step 3). */
export async function findExpiredSessions(limit = 50): Promise<Session[]> {
  return getDb().session.findMany({
    where: { status: 'active', expiresAt: { lte: new Date() } },
    orderBy: { expiresAt: 'asc' },
    take: limit,
  });
}

/**
 * The receipt's key: a hash of the session ID, so the receipt proves a deletion
 * happened without being traceable to a visitor.
 */
export function sessionHash(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}
