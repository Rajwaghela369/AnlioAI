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

/** Drafts summary, rules and business pack; nothing is saved until the owner continues. */
export async function draftBrief(workspaceId: string, text: string): Promise<BriefDraft> {
  const tables = (await getSupabaseDraft(workspaceId))?.tables.map((t) => t.name) ?? [];
  const output = await runBriefAgent(workspaceId, text, tables);
  logger.info('onboarding.brief_drafted', {
    workspace_id: workspaceId,
    rules: output.rules.length,
    chars: text.length,
  });
  return { sourceText: text, ...output };
}

export async function confirmBrief(
  workspaceId: string,
  brief: BriefDraft,
): Promise<{ next: string }> {
  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(step) < stepIndex('describe_business')) {
    throw new HttpError(409, 'Connect your database first.');
  }
  await saveDraft(workspaceId, 'brief', brief);
  if (stepIndex(step) < stepIndex('design_ontology')) {
    await goToStep(workspaceId, 'design_ontology');
  }
  return { next: '/onboarding/design_ontology' };
}
