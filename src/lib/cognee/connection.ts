import type { Workspace } from '@/generated/prisma/client';
import { HttpError } from '@/lib/api/http';
import { getEnv } from '@/lib/config/env';
import { getCredential, openCredential } from '@/lib/workspace/service';
import type { CogneeConnection } from './client';

/** Cognee Cloud tenants only: https and a *.cognee.ai host, so no other server can be reached. */
export function parseCogneeUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HttpError(400, 'Paste your Cognee Cloud URL, like https://tenant-….aws.cognee.ai');
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.cognee.ai')) {
    throw new HttpError(400, 'Only Cognee Cloud is supported: the URL must end in .cognee.ai');
  }
  return url.origin;
}

/** The business's own brain; every onboarding and engine call goes through this. */
export async function brainFor(workspaceId: string): Promise<CogneeConnection> {
  const stored = await getCredential(workspaceId, 'cognee_connection');
  if (!stored) throw new HttpError(409, 'Connect your Cognee brain first.');
  return JSON.parse(stored) as CogneeConnection;
}

/** For the deletion job, which runs on workspaces that are no longer usable. */
export function brainOfWorkspace(workspace: Workspace): CogneeConnection | null {
  const stored = openCredential(workspace, 'cognee_connection');
  return stored ? (JSON.parse(stored) as CogneeConnection) : null;
}

/** Our own test tenant from the environment, for check:infra only; null when not set. */
export function platformBrain(): CogneeConnection | null {
  const env = getEnv();
  if (!env.COGNEE_BASE_URL || !env.COGNEE_API_KEY) return null;
  return { baseUrl: env.COGNEE_BASE_URL, apiKey: env.COGNEE_API_KEY };
}
