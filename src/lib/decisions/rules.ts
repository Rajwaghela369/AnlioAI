import { backOfficeFor, type RuleRow, type StaffRow } from '@/lib/backoffice/adapter';

const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; rules: RuleRow[]; staff: StaffRow[] }>();

/** Rules and staff from the business's Notion, read live and kept for a minute. */
export async function rulesAndStaffFor(workspaceId: string) {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;
  const backOffice = await backOfficeFor(workspaceId);
  const [rules, staff] = [await backOffice.listRules(), await backOffice.listStaff()];
  const entry = { at: Date.now(), rules, staff };
  cache.set(workspaceId, entry);
  return entry;
}
