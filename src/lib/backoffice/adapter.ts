import type { Client } from '@notionhq/client';
import { HttpError } from '@/lib/api/http';
import { notionCall } from '@/lib/notion/client';
import { notionFor } from '@/lib/notion/connection';
import { getBackOfficeDraft } from '@/lib/onboarding/back-office-step';
import type { DbMapping } from '@/lib/onboarding/back-office-types';
import { saveDraft } from '@/lib/onboarding/state';
import { CONTRACT, type Priority, type Status } from './contract';
import { propertyFor, readProperty, text, toProperties, trash } from './notion';

export type NewRequest = {
  title: string;
  type?: string;
  customer?: string;
  subject?: string;
  amount?: number;
  priority?: Priority;
  owner?: string;
  traceLink?: string;
};

export type RequestState = {
  status: Status | null;
  outcomeNote: string | null;
  title: string | null;
  type: string | null;
  customer: string | null;
  subject: string | null;
  owner: string | null;
  /** Someone deleted the page in Notion. */
  trashed: boolean;
};

export type NewDecision = {
  case: string;
  caseType?: string;
  outcome?: 'Approved' | 'Rejected' | 'Escalated';
  rule?: string;
  decidedBy?: string;
  rationale?: string;
  date: string;
};

/** A row of their Decision Rules: the sentence is the rule; the other fields are optional notes. */
export type RuleRow = { pageId: string; text: string; active: boolean; approver: string | null };

/** A row of their Staff & Roles. */
export type StaffRow = {
  name: string;
  role: string | null;
  handles: string[];
  backup: string | null;
};

const MAX_ROWS = 100;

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
      const read = (key: string) => readProperty(page, requests.fields[key]?.name);
      const theirs = read('status');
      const ours = Object.entries(requests.statuses).find(([, name]) => name === theirs)?.[0];
      return {
        status: (ours as Status | undefined) ?? null,
        outcomeNote: read('outcomeNote'),
        title: read('title'),
        type: read('type'),
        customer: read('customer'),
        subject: read('subject'),
        owner: read('owner'),
        trashed: Boolean((page as { in_trash?: boolean }).in_trash),
      };
    },

    async createDecision(decision: NewDecision): Promise<string> {
      const decisions = draft.mapping.decisions;
      await assertStillMatches(notion, decisions);
      const page = await notionCall('decision.create', () =>
        notion.pages.create({
          parent: { type: 'data_source_id', data_source_id: decisions.dataSourceId },
          properties: toProperties(decisions, decision) as never,
        }),
      );
      return page.id;
    },

    /** Active and inactive rules, read live. Rows without a sentence are skipped. */
    async listRules(): Promise<RuleRow[]> {
      const part = draft.mapping.rules;
      const rows = await readRows(notion, part);
      return rows
        .map((page) => ({
          pageId: page.id,
          text: readProperty(page, part.fields.rule?.name)?.trim() ?? '',
          // Without an Active field every rule counts as active.
          active: part.fields.active
            ? readProperty(page, part.fields.active.name) === 'true'
            : true,
          approver: readProperty(page, part.fields.approver?.name)?.trim() || null,
        }))
        .filter((rule) => rule.text.length > 0);
    },

    async listStaff(): Promise<StaffRow[]> {
      const part = draft.mapping.staff;
      const rows = await readRows(notion, part);
      return rows
        .map((page) => ({
          name: readProperty(page, part.fields.name?.name)?.trim() ?? '',
          role: readProperty(page, part.fields.role?.name)?.trim() || null,
          handles: (readProperty(page, part.fields.handles?.name) ?? '')
            .split(',')
            .map((type) => type.trim())
            .filter(Boolean),
          backup: readProperty(page, part.fields.backup?.name)?.trim() || null,
        }))
        .filter((person) => person.name.length > 0);
    },

    hasPriority(): boolean {
      return Boolean(requests.fields.priority);
    },

    /** Adds the optional Priority field to their Requests, or maps theirs if it already fits. */
    async addPriorityField(): Promise<void> {
      if (requests.fields.priority) return;
      const spec = CONTRACT.requests.fields.priority;
      const ds = (await notionCall('request.fields', () =>
        notion.dataSources.retrieve({ data_source_id: requests.dataSourceId }),
      )) as { properties: Record<string, { type: string }> };
      const existing = ds.properties[spec.label];
      if (existing && existing.type !== 'select') {
        throw new HttpError(
          409,
          `${requests.title} already has a "${spec.label}" field of another kind. Rename it in Notion, then try again.`,
        );
      }
      if (!existing) {
        await notionCall('request.add_priority', () =>
          notion.dataSources.update({
            data_source_id: requests.dataSourceId,
            properties: { [spec.label]: propertyFor(spec) } as never,
          }),
        );
      }
      const fields = { ...requests.fields, priority: { name: spec.label, type: 'select' } };
      await saveDraft(workspaceId, 'backOffice', {
        ...draft,
        mapping: { ...draft.mapping, requests: { ...requests, fields } },
      });
    },

    /** Adds blocks (e.g. the Case Brief) to the body of a request page. */
    async appendToRequest(pageId: string, blocks: unknown[]): Promise<void> {
      await notionCall('request.append', () =>
        notion.blocks.children.append({ block_id: pageId, children: blocks as never }),
      );
    },

    /** A new page under their Reports page; Notion takes at most 100 blocks per call. */
    async createReport(title: string, blocks: unknown[]): Promise<{ id: string; url: string }> {
      const page = (await notionCall('report.create', () =>
        notion.pages.create({
          parent: { type: 'page_id', page_id: draft.reportsPageId },
          properties: { title: { title: text(title) } },
          children: blocks.slice(0, 100) as never,
        }),
      )) as { id: string; url?: string };
      return { id: page.id, url: page.url ?? draft.reportsUrl };
    },

    /** For test requests only; real requests stay in the business's Notion. */
    async removeRequest(pageId: string): Promise<void> {
      await trash(notion, 'page', pageId);
    },
  };
}

async function readRows(notion: Client, part: DbMapping): Promise<{ id: string }[]> {
  await assertStillMatches(notion, part);
  const result = await notionCall('backoffice.rows', () =>
    notion.dataSources.query({ data_source_id: part.dataSourceId, page_size: MAX_ROWS }),
  );
  return result.results;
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
