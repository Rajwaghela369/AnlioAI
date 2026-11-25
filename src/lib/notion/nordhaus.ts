import { getPlatformNotion, notionCall } from './client';

/**
 * The NordHaus workspace, as the code sees it.
 *
 * This is the "data mapping" part of the domain pack: which Notion data source
 * is Customer, Subject, Product and so on, and what each field is called there.
 * Nothing else in the codebase may name a Notion database or property — they
 * all come from here, so a rename is one edit and one failing check rather than
 * a silent write to nowhere.
 *
 * **Data source IDs, not database IDs.** On Notion's current API a database
 * holds one or more data sources, and it is the data source that queries run
 * against and that a new page's parent points at. The two IDs differ in this
 * workspace.
 *
 * The IDs below come from `npm run notion:schema -- --write`. Run
 * `verifyNordhausSchema()` (or `npm run notion:verify`) after any change in
 * Notion: it compares this map against the live workspace and names exactly
 * what moved.
 */

export const NORDHAUS = {
  customers: {
    dataSourceId: '4227ef17-2bef-81bd-8410-000b728a4aec',
    title: 'Name',
    props: {
      customerId: 'Customer ID',
      email: 'Email',
      joined: 'Joined',
      language: 'Language',
      tier: 'Tier',
      synthetic: 'Synthetic',
      orders: 'Orders',
      tickets: 'Tickets',
    },
    options: { language: ['EN', 'DE'], tier: ['Standard', 'VIP'] },
  },

  products: {
    dataSourceId: '4227ef17-2bef-81e1-bfc1-000b24fec407',
    title: 'Name',
    props: {
      sku: 'SKU',
      price: 'Price €',
      category: 'Category',
      imageUrl: 'Image URL',
      active: 'Active',
      orders: 'Orders',
      policies: 'Policies',
    },
    options: { category: ['Headphones', 'Speakers', 'Smart home'] },
  },

  /** The Subject concept for this pack: an order. */
  orders: {
    dataSourceId: '4227ef17-2bef-813d-bee3-000b333ad90d',
    title: 'Order No.',
    props: {
      customer: 'Customer',
      products: 'Products',
      amount: 'Amount €',
      orderDate: 'Order date',
      deliveredOn: 'Delivered on',
      status: 'Status',
      paymentStatus: 'Payment status',
      carrierStatus: 'Carrier status',
      tickets: 'Tickets',
    },
    options: {
      status: ['Placed', 'Shipped', 'Delivered', 'Returned'],
      paymentStatus: ['Paid', 'Refunded', 'Partially refunded', 'Duplicate charge'],
      carrierStatus: ['In transit', 'Delivered', 'Delayed', 'Lost'],
    },
  },

  policies: {
    dataSourceId: '4227ef17-2bef-8123-9fa8-000bbc7399a9',
    title: 'Name',
    props: {
      version: 'Version',
      summary: 'Summary',
      status: 'Status',
      category: 'Category',
      validFrom: 'Valid from',
      validTo: 'Valid to',
      products: 'Products',
    },
    options: {
      status: ['Draft', 'Active', 'Superseded'],
      category: ['All', 'Headphones', 'Speakers', 'Smart home'],
    },
  },

  tickets: {
    dataSourceId: '4227ef17-2bef-812b-bfa2-000bf4aaba20',
    title: 'Case ID',
    props: {
      customer: 'Customer',
      order: 'Order',
      summary: 'Summary',
      opened: 'Opened',
      status: 'Status',
      channel: 'Channel',
      language: 'Language',
      imageUrls: 'Image URLs',
      langfuseLink: 'Langfuse link',
    },
    options: {
      status: ['Open', 'Paused', 'Resolved'],
      channel: ['Chat', 'Email'],
      language: ['EN', 'DE'],
    },
  },

  staff: {
    dataSourceId: '4227ef17-2bef-81eb-b4a8-000b249d1ad6',
    title: 'Name',
    props: {
      role: 'Role',
      email: 'Email',
      approvalLimit: 'Approval limit €',
      onDuty: 'On duty',
      backup: 'Backup',
      calendar: 'Calendar',
    },
    options: {
      role: [
        'Support lead',
        'Finance manager',
        'Fraud reviewer',
        'Product owner',
        'Data protection',
      ],
    },
  },

  calendar: {
    dataSourceId: '4237ef17-2bef-81e6-a38c-000b1e5e129c',
    title: 'Title',
    props: {
      when: 'When',
      type: 'Type',
      status: 'Status',
      channel: 'Channel',
      topic: 'Topic',
      notes: 'Notes',
      staff: 'Staff',
      customer: 'Customer',
      ticket: 'Ticket',
    },
    options: {
      type: ['Availability', 'Appointment', 'Task', 'Deadline'],
      status: ['Available', 'Booked', 'Cancelled', 'To do', 'Done'],
      channel: ['Video call', 'Phone', 'In person'],
    },
  },
} as const;

export type NordhausConcept = keyof typeof NORDHAUS;

export type SchemaProblem = {
  concept: NordhausConcept;
  kind: 'data_source_missing' | 'property_missing' | 'option_missing';
  detail: string;
};

/**
 * Compares the map above against the live workspace.
 *
 * Returns every problem rather than the first, so one run tells you everything
 * that moved. A missing property matters as much as a missing database: Notion
 * silently ignores an unknown property on a create, so without this check a
 * renamed field becomes rows with quietly empty columns.
 */
export async function verifyNordhausSchema(): Promise<SchemaProblem[]> {
  const notion = getPlatformNotion();
  const problems: SchemaProblem[] = [];

  for (const [name, spec] of Object.entries(NORDHAUS)) {
    const concept = name as NordhausConcept;

    let live: { properties?: Record<string, { type: string } & Record<string, unknown>> };
    try {
      live = (await notionCall('dataSources.retrieve', () =>
        notion.dataSources.retrieve({ data_source_id: spec.dataSourceId }),
      )) as typeof live;
    } catch (error) {
      problems.push({
        concept,
        kind: 'data_source_missing',
        detail: `${spec.dataSourceId}: ${(error as Error).message}`,
      });
      continue;
    }

    const properties = live.properties ?? {};

    const expected: string[] = [spec.title, ...Object.values(spec.props)];
    for (const propName of expected) {
      if (!(propName in properties)) {
        problems.push({ concept, kind: 'property_missing', detail: `"${propName}"` });
      }
    }

    // Select and multi-select options are part of the contract too: writing an
    // option Notion does not know fails the whole page create.
    const options = (spec as { options?: Record<string, readonly string[]> }).options ?? {};
    for (const [key, wanted] of Object.entries(options)) {
      const propName = (spec.props as Record<string, string>)[key];
      const prop = properties[propName];
      if (!prop) continue;

      const config = prop[prop.type] as { options?: Array<{ name: string }> } | undefined;
      const liveNames = new Set((config?.options ?? []).map((o) => o.name));

      for (const option of wanted) {
        if (!liveNames.has(option)) {
          problems.push({
            concept,
            kind: 'option_missing',
            detail: `"${propName}" has no option "${option}"`,
          });
        }
      }
    }
  }

  return problems;
}

/** Throws with every problem listed, for callers that cannot continue. */
export async function assertNordhausSchema(): Promise<void> {
  const problems = await verifyNordhausSchema();
  if (problems.length === 0) return;

  const lines = problems.map((p) => `  - ${p.concept}: ${p.kind} — ${p.detail}`).join('\n');
  throw new Error(
    `The NordHaus Notion schema does not match src/lib/notion/nordhaus.ts:\n${lines}\n\n` +
      'Run `npm run notion:schema` to see the live workspace.',
  );
}
