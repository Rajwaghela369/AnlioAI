import { HttpError } from '@/lib/api/http';
import { auth } from '@/lib/auth/server';
import { workspaceForOwner } from '@/lib/workspace/owner';

/** For onboarding API routes: the signed-in owner's workspace that is still being set up. */
export async function onboardingWorkspaceId(): Promise<string> {
  const { data } = await auth.getSession();
  if (!data?.user) throw new HttpError(401, 'Please sign in again.');
  const workspace = await workspaceForOwner(data.user.id);
  if (workspace.status !== 'onboarding') {
    throw new HttpError(409, 'Your workspace is already set up.');
  }
  return workspace.id;
}
