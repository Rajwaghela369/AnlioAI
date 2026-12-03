import type { Client } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { CONTRACT_KEYS, type ContractKey } from '@/lib/backoffice/contract';
import { planMapping, type PartPlan } from '@/lib/backoffice/mapping';
import { suggestMapping } from '@/lib/backoffice/mapping-agent';
import {
  createContractDatabase,
  createReportsPage,
  discoverDatabases,
  toProperties,
  trash,
} from '@/lib/backoffice/notion';
import { logger } from '@/lib/logging/logger';
import { notionCall } from '@/lib/notion/client';
import { notionFor } from '@/lib/notion/connection';
import { withNotion } from '@/lib/notion/errors';
import type {
  ApplyInput,
  BackOfficeDraft,
  DatabaseInfo,
  DbMapping,
  MappingChoices,
  SetUpBackOfficeView,
  TeamInput,
} from './back-office-types';
import { getBriefDraft } from './brief-step';
import { getNotionDraft } from './notion-step';
import { getOnboarding, goToStep, requireStepReached, saveDraft } from './state';
import { stepIndex } from './steps';

export async function getBackOfficeDraft(workspaceId: string): Promise<BackOfficeDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const draft = drafts.backOffice as BackOfficeDraft | undefined;
  return draft?.mapping ? draft : null;
}

export async function getSetUpBackOfficeView(workspaceId: string): Promise<SetUpBackOfficeView> {
  const [notion, draft, brief] = await Promise.all([
    getNotionDraft(workspaceId),
    getBackOfficeDraft(workspaceId),
    getBriefDraft(workspaceId),
  ]);
  return {
    notion: notion && {
      workspaceName: notion.workspaceName,
      pageTitle: notion.pageTitle,
      pageUrl: notion.pageUrl,
    },
    draft,
    rules: brief?.rules ?? [],
  };
}

export async function discoverBackOffice(workspaceId: string): Promise<DatabaseInfo[]> {
  const { notion, pageId } = await open(workspaceId);
  return withNotion('backoffice.discover_failed', workspaceId, () =>
    discoverDatabases(notion, pageId),
  );
}

/** The AI's first guess at matching their databases; the owner checks it on screen. */
export async function suggestBackOffice(workspaceId: string): Promise<MappingChoices> {
  const databases = await discoverBackOffice(workspaceId);
  if (databases.length === 0) throw new HttpError(409, 'Your page has no databases to match.');
  return suggestMapping(workspaceId, databases);
}

/** Creates or maps the four databases and the Reports page; a second run replaces what we made before. */
export async function applyBackOffice(
  workspaceId: string,
  input: ApplyInput,
): Promise<BackOfficeDraft> {
  const { notion, pageId } = await open(workspaceId);
  const plans: PartPlan[] =
    input.mode === 'create'
      ? CONTRACT_KEYS.map((key) => ({ key, mode: 'create' as const }))
      : planMapping(input.choices, await discoverBackOffice(workspaceId), input.addMissing);

  const previous = await getBackOfficeDraft(workspaceId);
  if (previous) await startOver(workspaceId, notion, previous);

  const made: string[] = [];
  try {
    const mapping = {} as Record<ContractKey, DbMapping>;
    for (const plan of plans) {
      mapping[plan.key] = await buildPart(notion, pageId, plan);
      if (mapping[plan.key].created) made.push(mapping[plan.key].databaseId);
    }
    const reports = await createReportsPage(notion, pageId);
    const draft: BackOfficeDraft = {
      mode: input.mode === 'create' ? 'created' : 'mapped',
      mapping,
      reportsPageId: reports.id,
      reportsUrl: reports.url,
      savedAt: new Date().toISOString(),
    };
    await saveDraft(workspaceId, 'backOffice', draft);
    logger.info('backoffice.applied', {
      workspace_id: workspaceId,
      mode: draft.mode,
      created: made.length,
      mapped: plans.length - made.length,
    });
    return draft;
  } catch (error) {
    // Half a back office is worse than none: remove what this run created.
    for (const id of made) await trash(notion, 'database', id).catch(() => undefined);
    return withNotion('backoffice.apply_failed', workspaceId, () => Promise.reject(error));
  }
}

async function buildPart(notion: Client, pageId: string, plan: PartPlan): Promise<DbMapping> {
  if (plan.mode === 'create') return createContractDatabase(notion, pageId, plan.key);
  if (Object.keys(plan.add).length > 0) {
    await notionCall('backoffice.add_fields', () =>
      notion.dataSources.update({
        data_source_id: plan.db.dataSourceId,
        properties: plan.add as never,
      }),
    );
  }
  return {
    databaseId: plan.db.id,
    dataSourceId: plan.db.dataSourceId,
    title: plan.db.title,
    url: plan.db.url,
    created: false,
    fields: plan.fields,
    statuses: plan.statuses,
  };
}

/** Moves what we created last time to Notion's trash. Their own databases stay untouched. */
async function startOver(workspaceId: string, notion: Client, previous: BackOfficeDraft) {
  await withNotion('backoffice.start_over_failed', workspaceId, async () => {
    for (const id of previous.team?.pageIds ?? []) await trash(notion, 'page', id);
    for (const part of Object.values(previous.mapping)) {
      if (part.created) await trash(notion, 'database', part.databaseId);
    }
    await trash(notion, 'page', previous.reportsPageId);
  });
  logger.info('backoffice.started_over', { workspace_id: workspaceId });
}

/** Writes staff and the kept rules to Notion. Saving again replaces the rows written before. */
export async function saveTeam(workspaceId: string, input: TeamInput): Promise<BackOfficeDraft> {
  const { notion } = await open(workspaceId);
  const draft = await getBackOfficeDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Set up the back office first.');
  const known = new Set((await getBriefDraft(workspaceId))?.rules ?? []);
  if (input.rules.some((rule) => !known.has(rule))) {
    throw new HttpError(400, 'Some rules changed meanwhile. Reload the page and try again.');
  }

  await withNotion('backoffice.team_replace_failed', workspaceId, async () => {
    for (const id of draft.team?.pageIds ?? []) await trash(notion, 'page', id);
  });

  const written: string[] = [];
  const addRow = async (part: DbMapping, values: Record<string, unknown>) => {
    const page = await notionCall('backoffice.row', () =>
      notion.pages.create({
        parent: { type: 'data_source_id', data_source_id: part.dataSourceId },
        properties: toProperties(part, values) as never,
      }),
    );
    written.push(page.id);
  };

  try {
    for (const person of input.staff) await addRow(draft.mapping.staff, person);
    for (const rule of input.rules) await addRow(draft.mapping.rules, { rule, active: true });
  } catch (error) {
    for (const id of written) await trash(notion, 'page', id).catch(() => undefined);
    return withNotion('backoffice.team_failed', workspaceId, () => Promise.reject(error));
  }

  const next: BackOfficeDraft = {
    ...draft,
    team: {
      staff: input.staff.length,
      rules: input.rules.length,
      pageIds: written,
      savedAt: new Date().toISOString(),
    },
  };
  await saveDraft(workspaceId, 'backOffice', next);
  logger.info('backoffice.team_saved', {
    workspace_id: workspaceId,
    staff: input.staff.length,
    rules: input.rules.length,
  });
  return next;
}

export async function confirmBackOffice(workspaceId: string): Promise<{ next: string }> {
  const step = await requireStepReached(workspaceId, 'set_up_back_office');
  const draft = await getBackOfficeDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'Set up the back office first.');
  if (!draft.team?.staff) throw new HttpError(409, 'Add the people who handle requests first.');
  if (stepIndex(step) < stepIndex('review')) await goToStep(workspaceId, 'review');
  return { next: '/onboarding/review' };
}

async function open(workspaceId: string) {
  await requireStepReached(workspaceId, 'set_up_back_office');
  const page = await getNotionDraft(workspaceId);
  if (!page) throw new HttpError(409, 'Connect Notion first.');
  return { notion: await notionFor(workspaceId), pageId: page.pageId };
}
