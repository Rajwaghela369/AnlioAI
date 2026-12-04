import { HttpError } from '@/lib/api/http';
import { backOfficeFor } from '@/lib/backoffice/adapter';
import { logger } from '@/lib/logging/logger';
import { getBackOfficeDraft } from '@/lib/onboarding/back-office-step';
import { withNotion } from '@/lib/notion/errors';
import type { HomeView } from './types';

export async function getHomeView(workspaceId: string): Promise<HomeView> {
  const draft = await getBackOfficeDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'The back office is not set up yet.');
  const base = {
    rulesUrl: draft.mapping.rules.url,
    requestsUrl: draft.mapping.requests.url,
    hasPriority: Boolean(draft.mapping.requests.fields.priority),
  };
  try {
    const rules = await withNotion('home.rules_failed', workspaceId, async () =>
      (await backOfficeFor(workspaceId)).listRules(),
    );
    return {
      ...base,
      rules: rules.map(({ text, active, approver }) => ({ text, active, approver })),
      rulesError: null,
    };
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    // The page still loads; the card says what went wrong.
    return { ...base, rules: null, rulesError: (error as Error).message };
  }
}

export async function addPriorityField(workspaceId: string): Promise<void> {
  await withNotion('home.priority_failed', workspaceId, async () =>
    (await backOfficeFor(workspaceId)).addPriorityField(),
  );
  logger.info('backoffice.priority_added', { workspace_id: workspaceId });
}
