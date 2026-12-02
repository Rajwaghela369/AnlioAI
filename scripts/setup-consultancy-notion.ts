import 'dotenv/config';

import { getEnv } from '@/lib/config/env';
import { clientForToken, notionCall } from '@/lib/notion/client';

// The consultancy's existing back office: field names differ from our contract on purpose.
const TITLE = 'Support Tickets';

const text = (content: string) => [{ type: 'text' as const, text: { content } }];

const SAMPLE_TICKETS = [
  {
    ticket: 'Missing language certificate',
    state: 'Waiting on student',
    topic: 'Documents',
    student: 'S-0007',
    handler: 'Jonas Weber',
  },
  {
    ticket: 'Visa appointment for the UK',
    state: 'New',
    topic: 'Visa',
    student: 'S-0007',
    handler: '',
  },
  {
    ticket: 'Refund for cancelled PREMIUM package',
    state: 'In progress',
    topic: 'Costs',
    student: 'S-0003',
    handler: 'Mia Schulz',
    amount: 450,
  },
  {
    ticket: 'Is there a scholarship for Canada?',
    state: 'New',
    topic: 'Applications',
    student: 'S-0005',
    handler: '',
  },
  {
    ticket: 'Transcript translation question',
    state: 'Closed',
    topic: 'Documents',
    student: 'S-0002',
    handler: 'Jonas Weber',
  },
];

/** Databases titled TITLE directly under the demo page (search lags, so read the page itself). */
async function findExisting(token: string, parentId: string): Promise<string[]> {
  const notion = clientForToken(token);
  const res = await notionCall('consultancy.children', () =>
    notion.blocks.children.list({ block_id: parentId, page_size: 100 }),
  );
  return res.results
    .filter((b) => {
      const block = b as { type?: string; child_database?: { title: string }; in_trash?: boolean };
      return (
        block.type === 'child_database' && block.child_database?.title === TITLE && !block.in_trash
      );
    })
    .map((b) => b.id);
}

async function main() {
  const { NOTION_TOKEN: token, NOTION_DEMO_PARENT_PAGE_ID: parentId } = getEnv();
  if (!token || !parentId) throw new Error('Set NOTION_TOKEN and NOTION_DEMO_PARENT_PAGE_ID');

  const existing = await findExisting(token, parentId);
  if (existing.length > 0) {
    console.log(`"${TITLE}" already exists under the demo page; nothing to do.`);
    return;
  }

  const notion = clientForToken(token);
  const db = await notionCall('consultancy.create_db', () =>
    notion.databases.create({
      parent: { type: 'page_id', page_id: parentId },
      title: text(TITLE),
      initial_data_source: {
        properties: {
          Ticket: { title: {} },
          'Ticket state': {
            select: {
              options: [
                { name: 'New', color: 'blue' },
                { name: 'In progress', color: 'yellow' },
                { name: 'Waiting on student', color: 'orange' },
                { name: 'Closed', color: 'green' },
              ],
            },
          },
          Topic: {
            select: {
              options: ['Applications', 'Visa', 'Documents', 'Costs'].map((name) => ({ name })),
            },
          },
          'Student ID': { rich_text: {} },
          'Handled by': { rich_text: {} },
          'Amount (€)': { number: { format: 'euro' } },
          Opened: { date: {} },
          Resolution: { rich_text: {} },
        },
      },
    }),
  );

  const dataSourceId = (db as { data_sources?: Array<{ id: string }> }).data_sources?.[0]?.id;
  if (!dataSourceId) throw new Error('Notion created the database but returned no data source');

  for (const t of SAMPLE_TICKETS) {
    await notionCall('consultancy.create_row', () =>
      notion.pages.create({
        parent: { type: 'data_source_id', data_source_id: dataSourceId },
        properties: {
          Ticket: { title: text(t.ticket) },
          'Ticket state': { select: { name: t.state } },
          Topic: { select: { name: t.topic } },
          'Student ID': { rich_text: text(t.student) },
          'Handled by': { rich_text: t.handler ? text(t.handler) : [] },
          'Amount (€)': { number: t.amount ?? null },
          Opened: { date: { start: '2026-11-20' } },
        },
      }),
    );
  }

  console.log(`Created "${TITLE}" with ${SAMPLE_TICKETS.length} tickets under the demo page.`);
}

main().catch((error: unknown) => {
  console.error(`Notion setup failed: ${(error as Error).message}`);
  process.exitCode = 1;
});
