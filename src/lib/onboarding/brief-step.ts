import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import { runBriefAgent } from './brief-agent';
import { briefDraftSchema, type BriefDraft, type DescribeBusinessView } from './brief-types';
import { getOnboarding, goToStep, saveDraft } from './state';
import { stepIndex } from './steps';
import { getSupabaseDraft } from './supabase-step';

export async function getBriefDraft(workspaceId: string): Promise<BriefDraft | null> {
  const { drafts } = await getOnboarding(workspaceId);
  const parsed = briefDraftSchema.safeParse(drafts.brief);
  return parsed.success ? parsed.data : null;
}

export async function getDescribeBusinessView(workspaceId: string): Promise<DescribeBusinessView> {
  return { draft: await getBriefDraft(workspaceId) };
}

/** Drafts summary, rules and business pack, and saves them at once so a reload doesn't lose them. */
export async function draftBrief(workspaceId: string, text: string): Promise<BriefDraft> {
  await requireStep(workspaceId, 'describe_business');
  const tables = (await getSupabaseDraft(workspaceId))?.tables.map((t) => t.name) ?? [];
  const output = await runBriefAgent(workspaceId, text, tables);
  const draft: BriefDraft = { sourceText: text, ...output };
  await saveDraft(workspaceId, 'brief', draft);
  logger.info('onboarding.brief_draft_saved', { workspace_id: workspaceId });
  return draft;
}

async function requireStep(workspaceId: string, needed: 'describe_business') {
  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(step) < stepIndex(needed)) throw new HttpError(409, 'Connect your database first.');
}

export async function confirmBrief(
  workspaceId: string,
  brief: BriefDraft,
): Promise<{ next: string }> {
  await requireStep(workspaceId, 'describe_business');
  await saveDraft(workspaceId, 'brief', brief);
  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(step) < stepIndex('design_ontology')) {
    await goToStep(workspaceId, 'design_ontology');
  }
  return { next: '/onboarding/design_ontology' };
}
