import { redirect } from 'next/navigation';
import { requireUser, type CurrentUser } from '@/lib/auth/user';
import { workspaceForOwner } from '@/lib/workspace/owner';
import { getOnboarding } from './state';
import type { OnboardingStepId } from './steps';

export type OnboardingContext = { user: CurrentUser; workspaceId: string; step: OnboardingStepId };

/** For onboarding pages: signed in, with a workspace that is still being set up. */
export async function requireOnboarding(): Promise<OnboardingContext> {
  const user = await requireUser();
  const workspace = await workspaceForOwner(user.id);
  if (workspace.status === 'active') redirect('/home');
  const { step } = await getOnboarding(workspace.id);
  return { user, workspaceId: workspace.id, step };
}

/** For the business home: signed in, with a finished workspace. */
export async function requireActiveWorkspace() {
  const user = await requireUser();
  const workspace = await workspaceForOwner(user.id);
  if (workspace.status !== 'active') redirect('/onboarding');
  return { user, workspace };
}
