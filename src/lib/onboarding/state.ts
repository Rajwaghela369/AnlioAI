import { getDb } from '@/lib/db/client';
import { HttpError } from '@/lib/api/http';
import { logger } from '@/lib/logging/logger';
import type { Prisma } from '@/generated/prisma/client';
import { isStepId, stepIndex, type OnboardingStepId } from './steps';

/** Draft sections saved between steps. */
export type DraftKey =
  'supabase' | 'brief' | 'ontology' | 'brain' | 'preview' | 'notion' | 'backOffice';
export type Drafts = Partial<Record<DraftKey, unknown>>;

export type OnboardingSnapshot = { step: OnboardingStepId; drafts: Drafts };

export async function getOnboarding(workspaceId: string): Promise<OnboardingSnapshot> {
  const row = await getDb().onboardingState.upsert({
    where: { workspaceId },
    create: { workspaceId },
    update: {},
  });
  const step = isStepId(row.step) ? row.step : 'connect_supabase';
  return { step, drafts: (row.drafts ?? {}) as Drafts };
}

export async function saveDraft(workspaceId: string, key: DraftKey, value: unknown): Promise<void> {
  const { drafts } = await getOnboarding(workspaceId);
  await getDb().$transaction([
    getDb().onboardingState.update({
      where: { workspaceId },
      data: { drafts: { ...drafts, [key]: value } as Prisma.InputJsonValue },
    }),
    touchWorkspace(workspaceId),
  ]);
}

/** Moves to `to` if it is the next step or an earlier one; skipping ahead is refused. */
export async function goToStep(workspaceId: string, to: OnboardingStepId): Promise<void> {
  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(to) > stepIndex(step) + 1) {
    throw new Error(`Cannot skip from ${step} to ${to}`);
  }
  await getDb().$transaction([
    getDb().onboardingState.update({ where: { workspaceId }, data: { step: to } }),
    touchWorkspace(workspaceId),
  ]);
  logger.info('onboarding.step', { workspace_id: workspaceId, step: to });
}

/** For step APIs: refuses work on a step the owner has not reached yet. */
export async function requireStepReached(
  workspaceId: string,
  needed: OnboardingStepId,
): Promise<OnboardingStepId> {
  const { step } = await getOnboarding(workspaceId);
  if (stepIndex(step) < stepIndex(needed)) {
    throw new HttpError(409, 'Finish the earlier steps first.');
  }
  return step;
}

/** Keeps the workspace from being swept as abandoned while the owner is active. */
function touchWorkspace(workspaceId: string) {
  return getDb().workspace.update({ where: { id: workspaceId }, data: { updatedAt: new Date() } });
}
