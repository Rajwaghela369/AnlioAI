import { getEnv } from '@/lib/config/env';
import { logger } from '@/lib/logging/logger';

/**
 * Thin HTTP client for Cognee Cloud.
 *
 * Cognee is a Python project; we never run it ourselves. Back-office agents
 * reach it through its MCP server from Phase 4 — this client is what Phase 1's
 * sync job, the deletion job and the health check use.
 *
 * Auth is the `X-Api-Key` header plus `X-Tenant-Id`; Bearer is not accepted.
 * Everything is scoped by `dataset`, and every session gets its own dataset
 * name, which is how one visitor's memory stays out of another's.
 */

export class CogneeError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'CogneeError';
  }
}

async function request<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const env = getEnv();
  const { timeoutMs = 30_000, ...rest } = init;

  const headers = new Headers(rest.headers);
  headers.set('accept', 'application/json');
  headers.set('X-Api-Key', env.COGNEE_API_KEY);
  headers.set('X-Tenant-Id', env.COGNEE_TENANT_ID);
  // FormData sets its own content-type with the multipart boundary.
  if (rest.body && !(rest.body instanceof FormData)) {
    headers.set('content-type', 'application/json');
  }

  const url = new URL(path, env.COGNEE_BASE_URL).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...rest, headers, signal: controller.signal });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      logger.warn('cognee.request_failed', { path, status: res.status, detail_len: detail.length });
      throw new CogneeError(`Cognee ${res.status} on ${path}`, res.status);
    }

    if (res.status === 204) return undefined as T;
    const raw = await res.text();
    return (raw ? JSON.parse(raw) : undefined) as T;
  } catch (error) {
    if (error instanceof CogneeError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new CogneeError(`Cognee timed out after ${timeoutMs}ms on ${path}`);
    }
    throw new CogneeError(`Cognee unreachable on ${path}: ${(error as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Liveness and credential check, used by `npm run check:infra`. */
export async function pingCognee(): Promise<{ reachable: true; health: unknown }> {
  const health = await request<unknown>('/health', { method: 'GET', timeoutMs: 15_000 });
  return { reachable: true, health };
}

/**
 * Add text to a dataset. `/api/v1/add` takes multipart form data: `data`
 * carries the content, `datasetName` the target. The sync job calls this with
 * one typed entity document at a time.
 */
export async function addText(params: {
  dataset: string;
  text: string;
  filename?: string;
}): Promise<void> {
  const form = new FormData();
  form.append(
    'data',
    new Blob([params.text], { type: 'text/plain' }),
    params.filename ?? 'document.txt',
  );
  form.append('datasetName', params.dataset);

  await request('/api/v1/add', { method: 'POST', body: form, timeoutMs: 60_000 });
}

/** Build the graph over what was added. Long running — worker only. */
export async function cognify(params: { dataset: string }): Promise<unknown> {
  return request('/api/v1/cognify', {
    method: 'POST',
    body: JSON.stringify({ datasets: [params.dataset] }),
    timeoutMs: 10 * 60_000,
  });
}

/** Query the graph. Phase 1's exit check runs "What did customer X order?" here. */
export async function search(params: {
  dataset: string;
  query: string;
  searchType?: 'GRAPH_COMPLETION' | 'RAG_COMPLETION' | 'INSIGHTS' | 'CHUNKS';
}): Promise<unknown> {
  return request('/api/v1/search', {
    method: 'POST',
    body: JSON.stringify({
      query: params.query,
      searchType: params.searchType ?? 'GRAPH_COMPLETION',
      datasets: [params.dataset],
    }),
    timeoutMs: 120_000,
  });
}

export type CogneeDataset = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string | null;
  ownerId: string;
};

/** Every dataset in the tenant. The deletion step uses this to resolve a name. */
export async function listDatasets(): Promise<CogneeDataset[]> {
  return request<CogneeDataset[]>('/api/v1/datasets/', { method: 'GET', timeoutMs: 20_000 });
}

export async function findDataset(name: string): Promise<CogneeDataset | undefined> {
  return (await listDatasets()).find((d) => d.name === name);
}

/**
 * Deletes a dataset by name, for the deletion job's Cognee step.
 *
 * `DELETE /api/v1/datasets/{dataset_id}` takes the dataset's UUID, not its
 * name, so the name is resolved against the listing first. Absence is decided
 * by that listing — not by a 404 from the delete call, which could equally
 * mean a wrong path or a changed route. Reading a 404 as "already gone" would
 * let the step pass while a visitor's memory stayed behind, and the receipt
 * would claim it was erased.
 *
 * Returns what happened, so the step records `done` or `skipped` honestly.
 */
export async function deleteDatasetByName(name: string): Promise<'deleted' | 'absent'> {
  const dataset = await findDataset(name);
  if (!dataset) return 'absent';

  await request(`/api/v1/datasets/${encodeURIComponent(dataset.id)}`, {
    method: 'DELETE',
    timeoutMs: 60_000,
  });

  // Confirm it is gone rather than trusting the status code.
  if (await findDataset(name)) {
    throw new CogneeError(`Dataset "${name}" still present after delete`);
  }

  return 'deleted';
}
