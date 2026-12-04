import { logger } from '@/lib/logging/logger';

/** Thin HTTP client for Cognee Cloud. Every call names the brain it talks to. */

/** One Cognee Cloud tenant: its URL and an API key. Never log `apiKey`. */
export type CogneeConnection = { baseUrl: string; apiKey: string };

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
  conn: CogneeConnection,
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 30_000, ...rest } = init;

  const headers = new Headers(rest.headers);
  headers.set('accept', 'application/json');
  headers.set('X-Api-Key', conn.apiKey);
  if (rest.body && !(rest.body instanceof FormData)) {
    headers.set('content-type', 'application/json');
  }

  const url = new URL(path, conn.baseUrl).toString();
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

/** Check Cognee liveness and credentials. */
export async function pingCognee(
  conn: CogneeConnection,
): Promise<{ reachable: true; health: unknown }> {
  const health = await request<unknown>(conn, '/health', { method: 'GET', timeoutMs: 15_000 });
  return { reachable: true, health };
}

export async function addTexts(
  conn: CogneeConnection,
  params: {
    dataset: string;
    texts: string[];
    nodeSet?: string[];
  },
): Promise<{ datasetId: string; dataIds: string[] }> {
  const response = await request<{ dataset_id: string; data_ids: string[] }>(
    conn,
    '/api/v1/add_text',
    {
      method: 'POST',
      body: JSON.stringify({
        textData: params.texts,
        datasetName: params.dataset,
        nodeSet: params.nodeSet,
      }),
      timeoutMs: 60_000,
    },
  );

  if (response.data_ids.length !== params.texts.length) {
    throw new CogneeError(
      `Cognee returned ${response.data_ids.length} data ids for ${params.texts.length} texts`,
    );
  }

  return { datasetId: response.dataset_id, dataIds: response.data_ids };
}

export async function cognify(
  conn: CogneeConnection,
  params: {
    dataset: string;
    graphModel?: Record<string, unknown>;
    /** Keys of ontologies uploaded with uploadOntology. */
    ontologyKeys?: string[];
    customPrompt?: string;
  },
): Promise<{ datasetId: string; pipelineRunId: string }> {
  const response = await request<Record<string, { dataset_id: string; pipeline_run_id: string }>>(
    conn,
    '/api/v1/cognify',
    {
      method: 'POST',
      body: JSON.stringify({
        datasets: [params.dataset],
        runInBackground: true,
        graphModel: params.graphModel,
        ontologyKey: params.ontologyKeys,
        customPrompt: params.customPrompt,
      }),
      timeoutMs: 60_000,
    },
  );

  const run = Object.values(response)[0];
  if (!run) throw new CogneeError(`Cognee returned no pipeline run for ${params.dataset}`);
  return { datasetId: run.dataset_id, pipelineRunId: run.pipeline_run_id };
}

export async function waitForCognify(
  conn: CogneeConnection,
  datasetId: string,
  options: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;
  const intervalMs = options.intervalMs ?? 10_000;
  const startedAt = Date.now();

  while (Date.now() - startedAt <= timeoutMs) {
    // No pipeline filter: the answer is then { [datasetId]: status }.
    const query = new URLSearchParams({ dataset: datasetId });
    const response = await request<unknown>(conn, `/api/v1/datasets/status?${query}`, {
      method: 'GET',
      timeoutMs: 60_000,
    });
    const detail = statusDetail(response, datasetId);

    if (detail?.status === 'DATASET_PROCESSING_COMPLETED') return;
    if (detail?.status === 'DATASET_PROCESSING_ERRORED') {
      throw new CogneeError(
        `Cognee cognify errored: ${detail.reason ?? detail.error ?? 'unknown error'}`,
      );
    }
    if (detail) {
      logger.info('cognee.cognify_progress', {
        dataset_id: datasetId,
        status: detail.status,
        ...(detail.progress === undefined ? {} : { progress: detail.progress }),
      });
    }

    if (Date.now() - startedAt + intervalMs > timeoutMs) break;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new CogneeError(`Cognee cognify timed out after ${timeoutMs}ms`);
}

function statusDetail(response: unknown, datasetId: string): StatusDetail | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const datasetStatus = (response as Record<string, unknown>)[datasetId];
  const direct = toStatusDetail(datasetStatus);
  if (direct) return direct;
  if (!datasetStatus || typeof datasetStatus !== 'object') return undefined;
  const pipelineStatus = (datasetStatus as Record<string, unknown>).cognify;
  return toStatusDetail(pipelineStatus);
}

type StatusDetail = {
  status: string;
  reason?: string | null;
  error?: string | null;
  progress?: unknown;
};

function toStatusDetail(value: unknown): StatusDetail | undefined {
  if (typeof value === 'string') return { status: value };
  if (
    value &&
    typeof value === 'object' &&
    typeof (value as Record<string, unknown>).status === 'string'
  ) {
    return value as StatusDetail;
  }
  return undefined;
}

export async function recall(
  conn: CogneeConnection,
  params: {
    dataset: string;
    query: string;
    nodeName?: string[];
    searchType?: string;
    topK?: number;
  },
): Promise<unknown> {
  return request(conn, '/api/v1/recall', {
    method: 'POST',
    body: JSON.stringify({
      query: params.query,
      datasets: [params.dataset],
      nodeName: params.nodeName,
      searchType: params.searchType,
      topK: params.topK,
    }),
    timeoutMs: 120_000,
  });
}

/** Asks with `stream: true` and yields the answer text as it arrives (plain JSON replies come as one piece). */
export async function* recallStream(
  conn: CogneeConnection,
  params: { dataset: string; query: string },
): AsyncGenerator<string> {
  const url = new URL('/api/v1/recall', conn.baseUrl);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-Api-Key': conn.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ query: params.query, datasets: [params.dataset], stream: true }),
    signal: AbortSignal.timeout(120_000),
  }).catch((error: Error) => {
    throw new CogneeError(`Cognee unreachable on /api/v1/recall: ${error.message}`);
  });
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    logger.warn('cognee.request_failed', {
      path: '/api/v1/recall',
      status: res.status,
      detail_len: detail.length,
    });
    throw new CogneeError(`Cognee ${res.status} on /api/v1/recall`, res.status);
  }

  if (!(res.headers.get('content-type') ?? '').includes('event-stream')) {
    const raw = await res.text();
    yield recallText(raw ? safeJson(raw) : '');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  const reader = res.body.getReader();
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    buffer += decoder.decode(read.value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const text = streamedText(line);
      if (text) yield text;
    }
  }
  const last = streamedText(buffer);
  if (last) yield last;
}

/** One server-sent line → its text, whether the data is a JSON event or plain text. */
function streamedText(line: string): string {
  if (!line.startsWith('data:')) return '';
  const data = line.slice(5).trimStart();
  if (!data || data === '[DONE]') return '';
  const value = safeJson(data);
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>;
    for (const field of ['delta', 'text', 'content', 'token', 'answer']) {
      if (typeof v[field] === 'string') return v[field] as string;
    }
  }
  return '';
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function recallText(result: unknown): string {
  const items = Array.isArray(result) ? result : [result];
  const texts = items.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    for (const field of ['answer', 'text', 'search_result']) {
      if (typeof value[field] === 'string' && value[field]) return [value[field] as string];
    }
    return [];
  });
  return texts.length ? texts.join('\n') : (JSON.stringify(result) ?? '');
}

/** Uploads an RDF ontology (Turtle) under a key that cognify can reference. */
export async function uploadOntology(
  conn: CogneeConnection,
  params: {
    key: string;
    turtle: string;
    description?: string;
  },
): Promise<void> {
  const form = new FormData();
  form.set('ontology_key', params.key);
  form.set(
    'ontology_file',
    new Blob([params.turtle], { type: 'text/turtle' }),
    `${params.key}.ttl`,
  );
  if (params.description) form.set('description', params.description);
  await request(conn, '/api/v1/ontologies', { method: 'POST', body: form, timeoutMs: 60_000 });
}

/** Uploaded ontologies, keyed by ontology key. */
export async function listOntologies(conn: CogneeConnection): Promise<Record<string, unknown>> {
  const result = await request<Record<string, unknown> | null>(conn, '/api/v1/ontologies', {
    method: 'GET',
    timeoutMs: 20_000,
  });
  return result ?? {};
}

export async function deleteOntology(
  conn: CogneeConnection,
  key: string,
): Promise<'deleted' | 'absent'> {
  // Cognee answers 400 for unknown keys, so look first.
  if (!(key in (await listOntologies(conn)))) return 'absent';
  await request(conn, `/api/v1/ontologies/${encodeURIComponent(key)}`, {
    method: 'DELETE',
    timeoutMs: 30_000,
  });
  return 'deleted';
}

export type CogneeDataset = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string | null;
  ownerId: string;
};

/** List datasets in the tenant. */
export async function listDatasets(conn: CogneeConnection): Promise<CogneeDataset[]> {
  return request<CogneeDataset[]>(conn, '/api/v1/datasets/', { method: 'GET', timeoutMs: 20_000 });
}

export async function findDataset(
  conn: CogneeConnection,
  name: string,
): Promise<CogneeDataset | undefined> {
  return (await listDatasets(conn)).find((d) => d.name === name);
}

/** Delete a dataset by name after resolving its UUID. */
export async function deleteDatasetByName(
  conn: CogneeConnection,
  name: string,
): Promise<'deleted' | 'absent'> {
  const dataset = await findDataset(conn, name);
  if (!dataset) return 'absent';

  await request(conn, `/api/v1/datasets/${encodeURIComponent(dataset.id)}`, {
    method: 'DELETE',
    timeoutMs: 60_000,
  });

  if (await findDataset(conn, name)) {
    throw new CogneeError(`Dataset "${name}" still present after delete`);
  }

  return 'deleted';
}
