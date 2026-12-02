import { getDb } from '@/lib/db/client';
import type { Workspace } from '@/generated/prisma/client';
import { createWorkspace } from './service';

/** The owner's workspace; created on first use. One per owner in the MVP. */
export async function workspaceForOwner(ownerUserId: string): Promise<Workspace> {
  const existing = await getDb().workspace.findFirst({
    where: { ownerUserId, status: { in: ['onboarding', 'active'] } },
    orderBy: { createdAt: 'asc' },
  });
  return existing ?? createWorkspace({ name: 'My business', ownerUserId });
}
