import { faker } from '@faker-js/faker';
import { collectAll, getPlatformNotion, notionCall } from './client';
import { NORDHAUS, assertNordhausSchema } from './nordhaus';
import { logger } from '@/lib/logging/logger';

/**
 * Synthetic NordHaus data, at the volumes the plan asks for: ~50 customers,
 * ~20 products, ~200 orders, 2 policy versions, ~60 past tickets.
 *
 * Three properties the script holds itself to:
 *
 * 1. **Deterministic.** Faker is seeded, so the same `--seed` produces the same
 *    people, orders and dates. Without that, a failing golden test in Phase 6
 *    could never be reproduced.
 * 2. **Idempotent.** Rows are matched on their business key (Customer ID, SKU,
 *    Order No., Case ID) and updated rather than added, so re-running does not
 *    double the shop.
 * 3. **Honest about what it did.** Returns created and updated counts per
 *    concept instead of claiming success.
 *
 * All of it is synthetic; no real customer data is involved. The `Synthetic`
 * checkbox on Customers marks it as such in the workspace itself.
 */

export type SeedVolumes = {
  customers: number;
  products: number;
  orders: number;
  tickets: number;
  /** Working days of delivery/installation availability to lay down. */
  availabilityDays: number;
};

export const DEFAULT_VOLUMES: SeedVolumes = {
  customers: 50,
  products: 20,
  orders: 200,
  tickets: 60,
  availabilityDays: 14,
};

export type ConceptResult = { created: number; updated: number };
export type SeedResult = Record<string, ConceptResult>;

type Row = { id: string; key: string };

const CATEGORIES = NORDHAUS.products.options.category;

/** Product names that read like a real catalogue rather than faker noise. */
const PRODUCT_LINES: Record<(typeof CATEGORIES)[number], string[]> = {
  Headphones: ['Fjord', 'Aurora', 'Nimbus', 'Tundra', 'Halo', 'Drift', 'Echo'],
  Speakers: ['Saga', 'Mistral', 'Boreal', 'Lagom', 'Vista', 'Kalda'],
  'Smart home': ['Hearth', 'Sentry', 'Lumen', 'Vapor', 'Kelvin', 'Orbit', 'Latch'],
};

const MODELS = ['One', 'Two', 'Pro', 'Mini', 'Max', 'Studio', 'Air'];

export async function seedNordhaus(
  options: { seed?: number; volumes?: Partial<SeedVolumes>; dryRun?: boolean } = {},
): Promise<SeedResult> {
  // A mismatched schema must stop the run: Notion ignores unknown properties
  // on a create, so seeding against a renamed field would write empty columns
  // and look like it worked.
  await assertNordhausSchema();

  const seed = options.seed ?? 20261125;
  const volumes = { ...DEFAULT_VOLUMES, ...options.volumes };
  faker.seed(seed);

  logger.info('seed.started', { seed, ...volumes, dry_run: options.dryRun ?? false });

  const result: SeedResult = {};

  const products = await seedProducts(volumes.products, options.dryRun);
  result.products = products.result;

  const customers = await seedCustomers(volumes.customers, options.dryRun);
  result.customers = customers.result;

  const policies = await seedPolicies(products.rows, options.dryRun);
  result.policies = policies.result;

  const orders = await seedOrders(volumes.orders, customers.rows, products.rows, options.dryRun);
  result.orders = orders.result;

  result.tickets = (
    await seedTickets(volumes.tickets, customers.rows, orders.rows, options.dryRun)
  ).result;

  result.availability = (await seedAvailability(volumes.availabilityDays, options.dryRun)).result;

  logger.info('seed.finished', {
    created: Object.values(result).reduce((n, r) => n + r.created, 0),
    updated: Object.values(result).reduce((n, r) => n + r.updated, 0),
  });

  return result;
}

/* ─── concepts ─────────────────────────────────────────────────────────────── */

async function seedProducts(count: number, dryRun?: boolean) {
  const spec = NORDHAUS.products;
  const existing = await existingByKey(spec.dataSourceId, spec.props.sku);
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  for (let i = 0; i < count; i += 1) {
    const category = CATEGORIES[i % CATEGORIES.length];
    const line = PRODUCT_LINES[category][i % PRODUCT_LINES[category].length];
    const model = MODELS[Math.floor(i / CATEGORIES.length) % MODELS.length];
    const sku = `NH-${category.slice(0, 2).toUpperCase()}-${String(i + 1).padStart(3, '0')}`;

    const properties = {
      [spec.title]: title(`NordHaus ${line} ${model}`),
      [spec.props.sku]: text(sku),
      [spec.props.price]: { number: faker.number.int({ min: 29, max: 899 }) },
      [spec.props.category]: select(category),
      [spec.props.imageUrl]: url(`https://assets.nordhaus.example/${sku.toLowerCase()}.jpg`),
      [spec.props.active]: { checkbox: faker.datatype.boolean({ probability: 0.9 }) },
    };

    const row = await upsert(spec.dataSourceId, existing, sku, properties, result, dryRun);
    if (row) rows.push(row);
  }

  return { result, rows };
}

async function seedCustomers(count: number, dryRun?: boolean) {
  const spec = NORDHAUS.customers;
  const existing = await existingByKey(spec.dataSourceId, spec.props.customerId);
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  for (let i = 0; i < count; i += 1) {
    const customerId = `C-${String(i + 1).padStart(4, '0')}`;
    const first = faker.person.firstName();
    const last = faker.person.lastName();

    const properties = {
      [spec.title]: title(`${first} ${last}`),
      [spec.props.customerId]: text(customerId),
      // .example is reserved for documentation, so no address can be real.
      [spec.props.email]: {
        email: `${first}.${last}`.toLowerCase().replace(/[^a-z.]/g, '') + '@example.com',
      },
      [spec.props.joined]: date(faker.date.past({ years: 3 })),
      [spec.props.language]: select(faker.helpers.arrayElement(spec.options.language)),
      [spec.props.tier]: select(
        faker.datatype.boolean({ probability: 0.2 }) ? 'VIP' : 'Standard',
      ),
      // Marks the row as synthetic in the workspace itself.
      [spec.props.synthetic]: { checkbox: true },
    };

    const row = await upsert(spec.dataSourceId, existing, customerId, properties, result, dryRun);
    if (row) rows.push(row);
  }

  return { result, rows };
}

/**
 * Two versions of the returns policy: one superseded, one active. The pair is
 * the point — decisions must cite the version that applied at the time, which
 * is impossible to test against a single version.
 */
async function seedPolicies(products: Row[], dryRun?: boolean) {
  const spec = NORDHAUS.policies;
  const existing = await existingByKey(spec.dataSourceId, spec.title, 'title');
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  const versions = [
    {
      name: 'Returns and refunds v1',
      version: 1,
      status: 'Superseded' as const,
      validFrom: '2024-01-01',
      validTo: '2025-06-30',
      summary:
        'Returns accepted within 14 days of delivery. Refunds to the original payment method ' +
        'within 10 working days. Return shipping paid by the customer unless the item is faulty.',
    },
    {
      name: 'Returns and refunds v2',
      version: 2,
      status: 'Active' as const,
      validFrom: '2025-07-01',
      validTo: undefined,
      summary:
        'Returns accepted within 30 days of delivery. Refunds to the original payment method ' +
        'within 5 working days. Return shipping paid by NordHaus. Faulty items are replaced ' +
        'or refunded at the customer’s choice.',
    },
  ];

  for (const v of versions) {
    const properties: Record<string, unknown> = {
      [spec.title]: title(v.name),
      [spec.props.version]: { number: v.version },
      [spec.props.summary]: text(v.summary),
      [spec.props.status]: select(v.status),
      [spec.props.category]: { multi_select: [{ name: 'All' }] },
      [spec.props.validFrom]: date(v.validFrom),
      [spec.props.products]: relation(products.slice(0, 5).map((p) => p.id)),
    };
    if (v.validTo) properties[spec.props.validTo] = date(v.validTo);

    const row = await upsert(spec.dataSourceId, existing, v.name, properties, result, dryRun);
    if (row) rows.push(row);
  }

  return { result, rows };
}

async function seedOrders(count: number, customers: Row[], products: Row[], dryRun?: boolean) {
  const spec = NORDHAUS.orders;
  const existing = await existingByKey(spec.dataSourceId, spec.title, 'title');
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  if (customers.length === 0 || products.length === 0) return { result, rows };

  for (let i = 0; i < count; i += 1) {
    const orderNo = `NH-${String(10_000 + i + 1)}`;
    const customer = customers[i % customers.length];
    const picked = faker.helpers.arrayElements(products, faker.number.int({ min: 1, max: 3 }));

    const orderDate = faker.date.recent({ days: 180 });
    const status = faker.helpers.arrayElement(spec.options.status);

    // Delivered and Returned orders have a delivery date; the others do not,
    // so "where is my order?" has something real to answer from.
    const delivered =
      status === 'Delivered' || status === 'Returned'
        ? new Date(orderDate.getTime() + faker.number.int({ min: 1, max: 9 }) * 86_400_000)
        : undefined;

    const properties: Record<string, unknown> = {
      [spec.title]: title(orderNo),
      [spec.props.customer]: relation([customer.id]),
      [spec.props.products]: relation(picked.map((p) => p.id)),
      [spec.props.amount]: { number: faker.number.int({ min: 29, max: 1899 }) },
      [spec.props.orderDate]: date(orderDate),
      [spec.props.status]: select(status),
      [spec.props.paymentStatus]: select(
        status === 'Returned'
          ? faker.helpers.arrayElement(['Refunded', 'Partially refunded'])
          : 'Paid',
      ),
      [spec.props.carrierStatus]: select(
        status === 'Placed'
          ? 'In transit'
          : status === 'Shipped'
            ? faker.helpers.arrayElement(['In transit', 'Delayed', 'Lost'])
            : 'Delivered',
      ),
    };
    if (delivered) properties[spec.props.deliveredOn] = date(delivered);

    const row = await upsert(spec.dataSourceId, existing, orderNo, properties, result, dryRun);
    if (row) rows.push(row);
  }

  return { result, rows };
}

const TICKET_SUMMARIES = [
  'Asked where the order is after the carrier marked it delayed.',
  'Reported the speaker arrived with a cracked grille; photo attached.',
  'Wanted to know whether the 30-day return window applies to a gift.',
  'Asked for an invoice copy for expenses.',
  'Received the wrong colour and asked for an exchange.',
  'Asked whether the headphones work with two devices at once.',
  'Charged twice for one order and asked for the duplicate back.',
  'Wanted to move an installation appointment to the following week.',
  'Asked if the smart plug supports the European energy tariff schedule.',
  'Package marked delivered but nothing arrived.',
];

async function seedTickets(count: number, customers: Row[], orders: Row[], dryRun?: boolean) {
  const spec = NORDHAUS.tickets;
  const existing = await existingByKey(spec.dataSourceId, spec.title, 'title');
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  if (customers.length === 0) return { result, rows };

  for (let i = 0; i < count; i += 1) {
    const caseId = `CASE-${String(i + 1).padStart(4, '0')}`;
    const customer = customers[i % customers.length];
    const order = orders.length > 0 ? orders[(i * 7) % orders.length] : undefined;

    const properties: Record<string, unknown> = {
      [spec.title]: title(caseId),
      [spec.props.customer]: relation([customer.id]),
      [spec.props.summary]: text(TICKET_SUMMARIES[i % TICKET_SUMMARIES.length]),
      [spec.props.opened]: date(faker.date.recent({ days: 120 })),
      // Past tickets, so most are resolved — they are precedent, not a queue.
      [spec.props.status]: select(
        faker.helpers.weightedArrayElement([
          { weight: 8, value: 'Resolved' },
          { weight: 1, value: 'Open' },
          { weight: 1, value: 'Paused' },
        ]),
      ),
      [spec.props.channel]: select(faker.helpers.arrayElement(spec.options.channel)),
      [spec.props.language]: select(faker.helpers.arrayElement(spec.options.language)),
    };
    if (order) properties[spec.props.order] = relation([order.id]);

    const row = await upsert(spec.dataSourceId, existing, caseId, properties, result, dryRun);
    if (row) rows.push(row);
  }

  return { result, rows };
}

/**
 * Free delivery and installation slots, so the Schedule case type has something
 * real to offer. Written as `Availability` rows with status `Available`;
 * booking a slot (Phase 2's calendar service) flips one to `Booked` and links
 * the customer.
 *
 * Slots are tied to the staff already in People & Roles rather than inventing
 * people — that database is maintained by hand.
 */
async function seedAvailability(workingDays: number, dryRun?: boolean) {
  const spec = NORDHAUS.calendar;
  const existing = await existingByKey(spec.dataSourceId, spec.title, 'title');
  const result: ConceptResult = { created: 0, updated: 0 };
  const rows: Row[] = [];

  const staff = await onDutyStaff();
  if (staff.length === 0) {
    logger.warn('seed.no_staff_on_duty', { note: 'skipping availability' });
    return { result, rows };
  }

  // Two slots a day per person: a morning and an afternoon window.
  const windows = [
    { hour: 9, label: '09:00–12:00' },
    { hour: 13, label: '13:00–16:00' },
  ];

  // From tomorrow, skipping weekends — a slot in the past is not bookable.
  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  let placed = 0;

  while (placed < workingDays) {
    day.setUTCDate(day.getUTCDate() + 1);
    const weekday = day.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    placed += 1;

    const stamp = day.toISOString().slice(0, 10);

    for (const person of staff) {
      for (const window of windows) {
        const start = new Date(day);
        start.setUTCHours(window.hour, 0, 0, 0);
        const end = new Date(start);
        end.setUTCHours(window.hour + 3, 0, 0, 0);

        const label = `${stamp} ${window.label} — ${person.name}`;

        const properties: Record<string, unknown> = {
          [spec.title]: title(label),
          [spec.props.when]: {
            date: { start: start.toISOString(), end: end.toISOString() },
          },
          [spec.props.type]: select('Availability'),
          [spec.props.status]: select('Available'),
          [spec.props.channel]: select('In person'),
          [spec.props.topic]: text('Delivery or installation window'),
          [spec.props.staff]: relation([person.id]),
        };

        const row = await upsert(spec.dataSourceId, existing, label, properties, result, dryRun);
        if (row) rows.push(row);
      }
    }
  }

  return { result, rows };
}

/** Staff marked on duty in People & Roles. */
async function onDutyStaff(): Promise<Array<{ id: string; name: string }>> {
  const spec = NORDHAUS.staff;

  const pages = await collectAll('dataSources.query', (cursor) =>
    getPlatformNotion()
      .dataSources.query({ data_source_id: spec.dataSourceId, page_size: 100, start_cursor: cursor })
      .then((r) => ({ results: r.results, next_cursor: r.next_cursor })),
  );

  const staff: Array<{ id: string; name: string }> = [];

  for (const page of pages as Array<{ id: string; properties?: Record<string, unknown> }>) {
    const onDuty = (page.properties?.[spec.props.onDuty] as { checkbox?: boolean } | undefined)
      ?.checkbox;
    if (!onDuty) continue;

    const name = (page.properties?.[spec.title] as { title?: Array<{ plain_text: string }> })?.title
      ?.map((t) => t.plain_text)
      .join('')
      .trim();

    if (name) staff.push({ id: page.id, name });
  }

  return staff;
}

/* ─── Notion plumbing ──────────────────────────────────────────────────────── */

/**
 * Existing rows by business key, so a second run updates instead of duplicating.
 * Read once per concept rather than queried per row: 200 orders would otherwise
 * be 200 extra requests against a 3-per-second limit.
 */
async function existingByKey(
  dataSourceId: string,
  keyProp: string,
  kind: 'text' | 'title' = 'text',
): Promise<Map<string, string>> {
  const pages = await collectAll('dataSources.query', (cursor) =>
    getPlatformNotion()
      .dataSources.query({ data_source_id: dataSourceId, page_size: 100, start_cursor: cursor })
      .then((r) => ({ results: r.results, next_cursor: r.next_cursor })),
  );

  const map = new Map<string, string>();

  for (const page of pages as Array<{ id: string; properties?: Record<string, unknown> }>) {
    const prop = page.properties?.[keyProp] as
      | { rich_text?: Array<{ plain_text: string }>; title?: Array<{ plain_text: string }> }
      | undefined;

    const value = (kind === 'title' ? prop?.title : prop?.rich_text)
      ?.map((t) => t.plain_text)
      .join('')
      .trim();

    if (value) map.set(value, page.id);
  }

  return map;
}

async function upsert(
  dataSourceId: string,
  existing: Map<string, string>,
  key: string,
  properties: Record<string, unknown>,
  result: ConceptResult,
  dryRun?: boolean,
): Promise<Row | undefined> {
  const known = existing.get(key);

  if (dryRun) {
    if (known) result.updated += 1;
    else result.created += 1;
    // A placeholder ID for rows that do not exist yet, so the concepts that
    // relate to them (orders to customers, tickets to orders) still get
    // counted. Without it a dry run on an empty workspace reports zero orders.
    return { id: known ?? `dry-run:${key}`, key };
  }

  const notion = getPlatformNotion();

  if (known) {
    await notionCall('pages.update', () =>
      notion.pages.update({
        page_id: known,
        properties: properties as Parameters<typeof notion.pages.update>[0]['properties'],
      }),
    );
    result.updated += 1;
    return { id: known, key };
  }

  const page = await notionCall('pages.create', () =>
    notion.pages.create({
      parent: { type: 'data_source_id', data_source_id: dataSourceId },
      properties: properties as Parameters<typeof notion.pages.create>[0]['properties'],
    }),
  );

  result.created += 1;
  existing.set(key, page.id);
  return { id: page.id, key };
}

/* ─── property helpers ─────────────────────────────────────────────────────── */

function title(value: string) {
  return { title: [{ type: 'text' as const, text: { content: value } }] };
}

function text(value: string) {
  return { rich_text: [{ type: 'text' as const, text: { content: value } }] };
}

function select(name: string) {
  return { select: { name } };
}

function url(value: string) {
  return { url: value };
}

function date(value: Date | string) {
  const iso = typeof value === 'string' ? value : value.toISOString().slice(0, 10);
  return { date: { start: iso } };
}

function relation(ids: string[]) {
  return { relation: ids.map((id) => ({ id })) };
}
