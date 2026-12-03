import type { Client } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { getCredential } from '@/lib/workspace/service';
import { clientForToken } from './client';

/** The business's own Notion integration; every back-office call goes through this. */
export async function notionFor(workspaceId: string): Promise<Client> {
  const token = await getCredential(workspaceId, 'notion_token');
  if (!token) throw new HttpError(409, 'Connect your Notion first.');
  return clientForToken(token);
}

/** "https://www.notion.so/team/Back-office-1a2b…?pvs=4" (or a bare ID) → dashed page ID. */
export function pageIdFromUrl(raw: string): string {
  const text = raw.trim();
  let path = text;
  try {
    const url = new URL(text);
    if (!/(^|\.)notion\.(so|site)$/.test(url.hostname)) throw new Error('not notion');
    path = url.pathname;
  } catch {
    if (/^https?:/i.test(text)) {
      throw new HttpError(400, 'Paste a link to a Notion page (notion.so).');
    }
  }
  const hex = path.replace(/-/g, '').match(/[0-9a-f]{32}(?=[^0-9a-f]*$)/i)?.[0];
  if (!hex)
    throw new HttpError(400, 'That link has no Notion page in it. Copy the page link again.');
  const id = hex.toLowerCase();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}
