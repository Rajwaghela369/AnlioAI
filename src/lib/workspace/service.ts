import { createHash } from 'node:crypto';
import { getDb } from '@/lib/db/client';
import { decryptSecret, encryptSecret, secretAad } from '@/lib/crypto/secrets';
import { logger } from '@/lib/logging/logger';
import type { ResourceKind, Workspace, WorkspaceEndReason } from '@/generated/prisma/client';

export type CredentialField = 'supabase_db_url' | 'notion_token' | 'cognee_connection';

const CREDENTIAL_COLUMN = {
  supabase_db_url: 'supabaseDbUrlEnc',
  notion_token: 'notionTokenEnc',
  cognee_connection: 'cogneeConnectionEnc',
} as const satisfies Record<CredentialField, keyof Workspace>;

export class WorkspaceUnavailableError extends Error {
  constructor(
    readonly workspaceId: string,
    readonly reason: 'not_found' | 'deleting' | 'deletion_failed',
  ) {
    super(`Workspace is unavailable: ${reason}`);
    this.name = 'WorkspaceUnavailableError';
  }
}

export async function createWorkspace(input: {
  name: string;
  ownerUserId?: string;
}): Promise<Workspace> {
  const workspace = await getDb().workspace.create({
    data: { name: input.name, ownerUserId: input.ownerUserId },
  });
  logger.info('workspace.created', { workspace_id: workspace.id });
  return workspace;
}

export async function getWorkspace(workspaceId: string): Promise<Workspace | null> {
  return getDb().workspace.findUnique({ where: { id: workspaceId } });
}

/** The gate for every request: refuses unknown workspaces and ones being deleted. */
export async function requireUsableWorkspace(workspaceId: string): Promise<Workspace> {
  const workspace = await getWorkspace(workspaceId);
  if (!workspace) throw new WorkspaceUnavailableError(workspaceId, 'not_found');
  if (workspace.status === 'deleting' || workspace.status === 'deletion_failed') {
    throw new WorkspaceUnavailableError(workspaceId, workspace.status);
  }
  return workspace;
}

export async function activateWorkspace(workspaceId: string): Promise<void> {
  await getDb().workspace.updateMany({
    where: { id: workspaceId, status: 'onboarding' },
    data: { status: 'active' },
  });
}

export async function setCredential(
  workspaceId: string,
  field: CredentialField,
  value: string,
): Promise<void> {
  await requireUsableWorkspace(workspaceId);
  await getDb().workspace.update({
    where: { id: workspaceId },
    data: { [CREDENTIAL_COLUMN[field]]: seal(workspaceId, field, value) },
  });
  logger.info('workspace.credential_set', { workspace_id: workspaceId, field });
}

/** Decrypts one credential at the moment of use; callers should not keep it. */
export async function getCredential(
  workspaceId: string,
  field: CredentialField,
): Promise<string | null> {
  const workspace = await requireUsableWorkspace(workspaceId);
  return openCredential(workspace, field);
}

/** Decrypts without the usability check; for the deletion job. */
export function openCredential(workspace: Workspace, field: CredentialField): string | null {
  const stored = workspace[CREDENTIAL_COLUMN[field]];
  if (!stored) return null;
  return decryptSecret(Buffer.from(stored), secretAad(workspace.id, field));
}

/** Prisma's `Bytes` wants a plain Uint8Array. */
function seal(workspaceId: string, field: CredentialField, value: string): Uint8Array<ArrayBuffer> {
  const sealed = encryptSecret(value, secretAad(workspaceId, field));
  const copy = new Uint8Array(new ArrayBuffer(sealed.length));
  copy.set(sealed);
  return copy;
}

/** Register a resource when you create it; unregistered resources can't be deleted later. */
export async function registerResource(
  workspaceId: string,
  kind: ResourceKind,
  ref: string,
): Promise<void> {
  await getDb().workspaceResource.upsert({
    where: { workspaceId_kind_ref: { workspaceId, kind, ref } },
    create: { workspaceId, kind, ref },
    update: {},
  });
  logger.info('workspace.resource_registered', { workspace_id: workspaceId, kind });
}

export async function listResources(workspaceId: string) {
  return getDb().workspaceResource.findMany({ where: { workspaceId }, orderBy: { id: 'asc' } });
}

/** Takes the workspace out of service; the deletion job does the rest. Idempotent. */
export async function requestDeletion(
  workspaceId: string,
  endReason: WorkspaceEndReason,
): Promise<void> {
  const { count } = await getDb().workspace.updateMany({
    where: { id: workspaceId, status: { in: ['onboarding', 'active'] } },
    data: { status: 'deleting', endReason },
  });
  if (count > 0) {
    logger.info('workspace.deletion_requested', {
      workspace_id: workspaceId,
      end_reason: endReason,
    });
  }
}

export function workspaceHash(workspaceId: string): string {
  return createHash('sha256').update(workspaceId).digest('hex');
}
