import { HttpError } from '@/lib/api/http';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logging/logger';
import { ontologySchema, type Ontology } from '@/lib/ontology/schema';
import { readOnlyUrlFor, withReadOnlyClient } from '@/lib/supabase/client';
import { getBackOfficeDraft } from './back-office-step';
import { getBrainDraft } from './brain-step';
import { getBriefDraft } from './brief-step';
import { startBuild } from './build-step';
import { getNotionDraft } from './notion-step';
import { getOntologyDraft } from './ontology-step';
import type { ReviewView } from './review-types';
import { goToStep, requireStepReached } from './state';
import { stepIndex } from './steps';
import { getSupabaseDraft } from './supabase-step';

export async function getReviewView(workspaceId: string): Promise<ReviewView> {
  const [supabase, brief, ontologyDraft, brain, notion, backOffice] = await Promise.all([
    getSupabaseDraft(workspaceId),
    getBriefDraft(workspaceId),
    getOntologyDraft(workspaceId),
    getBrainDraft(workspaceId),
    getNotionDraft(workspaceId),
    getBackOfficeDraft(workspaceId),
  ]);
  const ontology = ontologyDraft?.ontology ?? null;

  const missing: ReviewView['missing'] = [];
  const need = (ok: unknown, message: string, step: string) => {
    if (!ok) missing.push({ message, step });
  };
  need(supabase, 'Connect your Supabase database.', 'connect_supabase');
  need(brief, 'Describe your business.', 'describe_business');
  need(ontology, 'Design your map.', 'design_ontology');
  const invalid = ontology ? ontologySchema.safeParse(ontology).error?.issues[0]?.message : null;
  need(!invalid, `Your map needs a fix: ${invalid}.`, 'design_ontology');
  const issue = ontologyDraft?.issues[0];
  need(!issue, `Your map needs a fix: ${issue}`, 'design_ontology');
  need(brain, 'Connect your Cognee brain.', 'connect_brain');
  need(notion, 'Connect Notion.', 'connect_notion');
  need(backOffice, 'Set up your back office.', 'set_up_back_office');
  need(!backOffice || backOffice.team, 'Add the people who handle requests.', 'set_up_back_office');

  return {
    connections: {
      supabase: supabase ? `${supabase.projectRef} (${supabase.host})` : null,
      cognee: brain?.host ?? null,
      notion: notion && {
        workspaceName: notion.workspaceName,
        pageTitle: notion.pageTitle,
        pageUrl: notion.pageUrl,
      },
    },
    ontology,
    backOffice: backOffice && {
      parts: Object.values(backOffice.mapping).map((m) => ({
        title: m.title,
        url: m.url,
        created: m.created,
      })),
      reportsUrl: backOffice.reportsUrl,
      staff: backOffice.team?.staff ?? 0,
      rules: backOffice.team?.rules ?? 0,
    },
    brief: brief && { summary: brief.summary, rules: brief.rules, pack: brief.pack },
    size: ontology && supabase ? await countRecords(workspaceId, ontology) : null,
    missing,
  };
}

/** Saves the approved map as the brain's ontology version and starts the one complete build. */
export async function approveReview(
  workspaceId: string,
): Promise<{ next: string; run: () => Promise<void> }> {
  const step = await requireStepReached(workspaceId, 'review');
  const view = await getReviewView(workspaceId);
  if (view.missing.length > 0) throw new HttpError(409, view.missing[0].message);

  const version = await saveApprovedOntology(workspaceId, view.ontology!);
  if (stepIndex(step) < stepIndex('build')) await goToStep(workspaceId, 'build');
  const run = await startBuild(workspaceId);
  logger.info('review.approved', { workspace_id: workspaceId, ontology_version: version });
  return { next: '/onboarding/build', run };
}

/** A new version only when the map changed since the last approval. */
async function saveApprovedOntology(workspaceId: string, ontology: Ontology): Promise<number> {
  const db = getDb();
  const latest = await db.workspaceOntology.findFirst({
    where: { workspaceId },
    orderBy: { version: 'desc' },
  });
  const same = (spec: unknown) =>
    JSON.stringify({ ...(spec as Ontology), version: 0 }) ===
    JSON.stringify({ ...ontology, version: 0 });
  if (latest && same(latest.spec)) return latest.version;

  const version = (latest?.version ?? 0) + 1;
  await db.workspaceOntology.create({
    data: { workspaceId, version, spec: { ...ontology, version } },
  });
  return version;
}

/** Row counts per type, so the owner sees the size before paying for the build. */
async function countRecords(workspaceId: string, ontology: Ontology) {
  try {
    const url = await readOnlyUrlFor(workspaceId);
    return await withReadOnlyClient(url, async (client) => {
      const types = [];
      for (const type of ontology.types) {
        const table = `"${type.table.replaceAll('"', '""')}"`;
        const { rows } = await client.query<{ n: number }>(
          `select count(*)::int as n from public.${table}`,
        );
        types.push({ name: type.name, rows: rows[0]?.n ?? 0 });
      }
      return { types, total: types.reduce((sum, t) => sum + t.rows, 0) };
    });
  } catch (error) {
    logger.warn('review.count_failed', {
      workspace_id: workspaceId,
      error: (error as Error).name,
      code: (error as { code?: string }).code,
    });
    return null;
  }
}
