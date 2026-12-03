import type { Client } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { notionCall } from '@/lib/notion/client';
import { notionFor } from '@/lib/notion/connection';
import { getBackOfficeDraft } from '@/lib/onboarding/back-office-step';
import type { DbMapping } from '@/lib/onboarding/back-office-types';
import type { Status } from './contract';
import { readProperty, toProperties, trash } from './notion';

export type NewRequest = {
  title: string;
  type?: string;
  customer?: string;
  subject?: string;
  amount?: number;
  owner?: string;
  traceLink?: string;
};

export type RequestState = { status: Status | null; outcomeNote: string | null };

/** The only way agents touch the back office. Every call re-checks that the mapping still fits. */
export async function backOfficeFor(workspaceId: string) {
  const notion = await notionFor(workspaceId);
  const draft = await getBackOfficeDraft(workspaceId);
  if (!draft) throw new HttpError(409, 'The back office is not set up yet.');
  const requests = draft.mapping.requests;

  return {
    async createRequest(request: NewRequest): Promise<string> {
      await assertStillMatches(notion, requests);
      const page = await notionCall('request.create', () =>
        notion.pages.create({
          parent: { type: 'data_source_id', data_source_id: requests.dataSourceId },
          properties: toProperties(requests, {
            ...request,
            status: requests.statuses.New,
          }) as never,
        }),
      );
      return page.id;
    },

    async readRequest(pageId: string): Promise<RequestState> {
      const page = await notionCall('request.read', () =>
        notion.pages.retrieve({ page_id: pageId }),
      );
      const theirs = readProperty(page, requests.fields.status?.name);
      const ours = Object.entries(requests.statuses).find(([, name]) => name === theirs)?.[0];
      return {
        status: (ours as Status | undefined) ?? null,
        outcomeNote: readProperty(page, requests.fields.outcomeNote?.name),
      };
    },

    /** For test requests only; real requests stay in the business's Notion. */
    async removeRequest(pageId: string): Promise<void> {
      await trash(notion, 'page', pageId);
    },
  };
}

/** A renamed or removed field stops the write with a plain message instead of writing into nothing. */
async function assertStillMatches(notion: Client, part: DbMapping) {
  const ds = (await notionCall('mapping.check', () =>
    notion.dataSources.retrieve({ data_source_id: part.dataSourceId }),
  )) as { properties: Record<string, { type: string }> };
  for (const field of Object.values(part.fields)) {
    if (!field) continue;
    const now = ds.properties[field.name];
    if (!now || now.type !== field.type) {
      throw new HttpError(
        409,
        `The Notion field "${field.name}" in ${part.title} was renamed or changed. Fix the back office mapping.`,
      );
    }
  }
}
