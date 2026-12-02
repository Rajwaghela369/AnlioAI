import 'dotenv/config';

import { fakerDE } from '@faker-js/faker';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool, type PoolClient } from 'pg';

import { getEnv } from '@/lib/config/env';

type IdRow = { id: string };
type Customer = { code: string; firstName: string; lastName: string; city: string };
type Product = { sku: string; name: string; category: string; cents: number };
type Order = {
  number: string;
  customerCode: string;
  status: string;
  placedAt: Date;
  itemSkus: string[];
};

const small = process.argv.includes('--small');
const counts = small
  ? { customers: 10, products: 8, orders: 30, tickets: 12, staff: 4, appointments: 6 }
  : { customers: 50, products: 20, orders: 200, tickets: 60, staff: 12, appointments: 30 };
const from = new Date('2026-01-01T09:00:00.000Z');
const to = new Date('2026-11-30T18:00:00.000Z');

function values<T extends Record<string, unknown>>(
  rows: T[],
  columns: number,
): { text: string; params: unknown[] } {
  const params = rows.flatMap((row) => Object.values(row));
  const placeholders = rows.map((_, row) => {
    const start = row * columns;
    return `(${Array.from({ length: columns }, (_, column) => `$${start + column + 1}`).join(', ')})`;
  });
  return { text: placeholders.join(', '), params };
}

function dateBetween(): Date {
  return fakerDE.date.between({ from, to });
}

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

async function insertRows<T extends Record<string, unknown>>(
  client: PoolClient,
  statement: string,
  rows: T[],
  columns: number,
) {
  const data = values(rows, columns);
  return client.query<IdRow>(`${statement} values ${data.text} returning id`, data.params);
}

function makeCustomers(): Customer[] {
  return Array.from({ length: counts.customers }, (_, index) => {
    const person = fakerDE.person;
    const firstName = person.firstName();
    const lastName = person.lastName();
    return {
      code:
        index === counts.customers - 1
          ? 'C-0012'
          : `C-${String(index + 1 >= 12 ? index + 2 : index + 1).padStart(4, '0')}`,
      firstName,
      lastName,
      city: fakerDE.location.city(),
    };
  }).map((customer) =>
    customer.code === 'C-0012'
      ? { ...customer, firstName: 'Lena', lastName: 'Fischer', city: 'Berlin' }
      : customer,
  );
}

function makeProducts(): Product[] {
  const products: Product[] = [
    { sku: 'NH-BT-200', name: 'NH-BT-200 Bluetooth speaker', category: 'Audio', cents: 7999 },
    { sku: 'NH-TV-410', name: 'NH Vision 4K TV 55 inch', category: 'Television', cents: 64999 },
    { sku: 'NH-PH-120', name: 'NH Nova smartphone', category: 'Smartphones', cents: 42999 },
    { sku: 'NH-LP-510', name: 'NH Pro laptop 14 inch', category: 'Computers', cents: 89999 },
    { sku: 'NH-HS-310', name: 'NH Quiet wireless headphones', category: 'Audio', cents: 12999 },
    { sku: 'NH-CM-220', name: 'NH Home coffee machine', category: 'Kitchen', cents: 17999 },
    { sku: 'NH-GM-100', name: 'NH Play game console', category: 'Gaming', cents: 49999 },
    { sku: 'NH-CA-001', name: 'NH USB-C charging cable', category: 'Accessories', cents: 1999 },
  ];
  while (products.length < counts.products) {
    const number = products.length + 1;
    products.push({
      sku: `NH-AC-${String(number).padStart(3, '0')}`,
      name: `NH ${fakerDE.commerce.productName()}`,
      category: 'Accessories',
      cents: fakerDE.number.int({ min: 1500, max: 35000 }),
    });
  }
  return products;
}

function makeOrders(customers: Customer[], products: Product[]): Order[] {
  const lena = 'C-0012';
  const orders: Order[] = [
    {
      number: 'NH-10001',
      customerCode: lena,
      status: 'delivered',
      placedAt: new Date('2026-11-18T10:00:00Z'),
      itemSkus: [products[0].sku, products[4].sku],
    },
    {
      number: 'NH-10002',
      customerCode: lena,
      status: 'shipped',
      placedAt: new Date('2026-11-21T10:00:00Z'),
      itemSkus: [products[2].sku],
    },
    {
      number: 'NH-10003',
      customerCode: lena,
      status: 'paid',
      placedAt: new Date('2026-10-12T10:00:00Z'),
      itemSkus: [products[7].sku, products[5].sku],
    },
  ];
  for (let index = orders.length; index < counts.orders; index += 1) {
    const customer = customers[index % (customers.length - 1)];
    const itemCount = fakerDE.number.int({ min: 1, max: Math.min(3, products.length) });
    const itemSkus = fakerDE.helpers
      .arrayElements(products, itemCount)
      .map((product) => product.sku);
    const status = fakerDE.helpers.arrayElement([
      'placed',
      'paid',
      'shipped',
      'delivered',
      'cancelled',
      'returned',
    ]);
    orders.push({
      number: `NH-${String(10001 + index).padStart(5, '0')}`,
      customerCode: customer.code,
      status,
      placedAt: dateBetween(),
      itemSkus,
    });
  }
  return orders;
}

async function seed() {
  let env;
  try {
    env = getEnv();
  } catch (error) {
    throw new Error(`Could not load seed configuration: ${(error as Error).message}`);
  }
  if (!env.DEMO_SUPABASE_ADMIN_URL) {
    throw new Error('DEMO_SUPABASE_ADMIN_URL is required to seed NordHaus. Add it to .env.');
  }

  fakerDE.seed(42);
  const pool = new Pool({
    connectionString: env.DEMO_SUPABASE_ADMIN_URL,
    ssl: { rejectUnauthorized: false },
  });
  const client = await pool.connect();
  try {
    const schema = await readFile(
      fileURLToPath(new URL('../supabase/nordhaus/schema.sql', import.meta.url)),
      'utf8',
    );
    await client.query('begin');
    await client.query(schema);

    const customers = makeCustomers();
    const products = makeProducts();
    const customerRows = customers.map((customer, index) => ({
      customer_code: customer.code,
      first_name: customer.firstName,
      last_name: customer.lastName,
      email: `${customer.firstName}.${customer.lastName}.${index}@example.de`.toLowerCase(),
      phone: fakerDE.phone.number(),
      city: customer.city,
      country: 'DE',
      preferred_language: index % 5 === 0 ? 'en' : 'de',
      marketing_opt_in: index % 3 === 0,
      created_at: dateBetween(),
    }));
    const customerResult = await insertRows(
      client,
      'insert into public.customers (customer_code, first_name, last_name, email, phone, city, country, preferred_language, marketing_opt_in, created_at)',
      customerRows,
      10,
    );
    const customerIds = new Map(
      customers.map((customer, index) => [customer.code, customerResult.rows[index].id]),
    );

    const productRows = products.map((product) => ({
      sku: product.sku,
      name: product.name,
      category: product.category,
      price_eur: money(product.cents),
      warranty_months: 24,
      active: true,
    }));
    const productResult = await insertRows(
      client,
      'insert into public.products (sku, name, category, price_eur, warranty_months, active)',
      productRows,
      6,
    );
    const productIds = new Map(
      products.map((product, index) => [product.sku, productResult.rows[index].id]),
    );

    const orders = makeOrders(customers, products);
    const orderRows = orders.map((order) => {
      const total = order.itemSkus.reduce(
        (sum, sku) => sum + (products.find((product) => product.sku === sku)?.cents ?? 0),
        0,
      );
      return {
        order_number: order.number,
        customer_id: customerIds.get(order.customerCode),
        status: order.status,
        total_eur: money(total),
        placed_at: order.placedAt,
      };
    });
    const orderResult = await insertRows(
      client,
      'insert into public.orders (order_number, customer_id, status, total_eur, placed_at)',
      orderRows,
      5,
    );
    const orderIds = new Map(
      orders.map((order, index) => [order.number, orderResult.rows[index].id]),
    );

    const itemRows = orders.flatMap((order) =>
      order.itemSkus.map((sku) => ({
        order_id: orderIds.get(order.number),
        product_id: productIds.get(sku),
        quantity: 1,
        unit_price_eur: money(products.find((product) => product.sku === sku)?.cents ?? 0),
      })),
    );
    await insertRows(
      client,
      'insert into public.order_items (order_id, product_id, quantity, unit_price_eur)',
      itemRows,
      4,
    );

    const shipped = orders.filter((order) =>
      ['shipped', 'delivered', 'returned'].includes(order.status),
    );
    const shipmentRows = shipped.map((order, index) => ({
      order_id: orderIds.get(order.number),
      carrier: ['DHL', 'DPD', 'Hermes'][index % 3],
      tracking_number: `DE${String(420000000 + index)}`,
      status:
        order.status === 'delivered'
          ? 'delivered'
          : order.status === 'shipped'
            ? 'in_transit'
            : 'returned',
      shipped_at: order.placedAt,
      delivered_at:
        order.status === 'delivered'
          ? new Date(Math.min(order.placedAt.getTime() + 2 * 86400000, to.getTime()))
          : null,
    }));
    await insertRows(
      client,
      'insert into public.shipments (order_id, carrier, tracking_number, status, shipped_at, delivered_at)',
      shipmentRows,
      6,
    );

    await client.query(`insert into public.policies (code, version, title, body, effective_from, effective_to) values
      ('returns', 1, '14-day returns', 'Customers may return unused items within 14 days.', '2025-01-01', '2025-12-31'),
      ('returns', 2, '30-day returns', 'Customers may return unused items within 30 days.', '2026-01-01', null),
      ('damage', 1, 'Damaged deliveries', 'Report visible transport damage within 7 days with photos.', '2026-01-01', null),
      ('warranty', 1, 'Warranty service', 'NordHaus products include a 24-month warranty.', '2026-01-01', null)`);

    const staffRows = Array.from({ length: counts.staff }, (_, index) => ({
      name: fakerDE.person.fullName(),
      email: `staff${index + 1}@nordhaus.example`,
      role:
        index === 0
          ? 'team_lead'
          : index === 1
            ? 'warehouse'
            : index === 2
              ? 'finance'
              : 'support_agent',
      active: true,
    }));
    const staffResult = await insertRows(
      client,
      'insert into public.staff (name, email, role, active)',
      staffRows,
      4,
    );
    const staffIds = staffResult.rows.map((row) => row.id);
    const btId = productIds.get('NH-BT-200');
    const deliveredOrder = orders[0];
    const ticketRows = Array.from({ length: counts.tickets }, (_, index) => {
      const damage = index < (small ? 2 : 5);
      const warrantyQuestion = index >= (small ? 2 : 5) && index < (small ? 5 : 10);
      const contradiction = index === counts.tickets - 1;
      const customerCode = contradiction
        ? deliveredOrder.customerCode
        : warrantyQuestion
          ? customers[(index + 1) % (customers.length - 1)].code
          : customers[index % (customers.length - 1)].code;
      const createdAt = dateBetween();
      return {
        ticket_number: `T-${String(index + 1).padStart(4, '0')}`,
        customer_id: customerIds.get(customerCode),
        order_id: contradiction ? orderIds.get(deliveredOrder.number) : null,
        product_id: damage ? btId : null,
        channel: fakerDE.helpers.arrayElement(['email', 'chat', 'phone']),
        category: damage
          ? 'damage'
          : warrantyQuestion
            ? 'question'
            : contradiction
              ? 'delivery'
              : 'other',
        subject: damage
          ? 'Bluetooth speaker arrived damaged'
          : warrantyQuestion
            ? 'Can I extend my warranty?'
            : contradiction
              ? 'My parcel never arrived'
              : fakerDE.helpers.arrayElement([
                  'Order question',
                  'Delivery update',
                  'Return request',
                ]),
        description: damage
          ? 'The NH-BT-200 has a cracked housing.'
          : warrantyQuestion
            ? 'Can I extend my warranty?'
            : contradiction
              ? 'The carrier says delivered, but I never received the parcel.'
              : 'Customer needs help with this request.',
        status: warrantyQuestion
          ? 'open'
          : contradiction
            ? 'open'
            : index % 3 === 0
              ? 'resolved'
              : 'waiting',
        assigned_staff_id: warrantyQuestion ? null : staffIds[index % staffIds.length],
        created_at: createdAt,
        resolved_at:
          warrantyQuestion || contradiction
            ? null
            : new Date(Math.min(createdAt.getTime() + 86400000, to.getTime())),
        resolution: warrantyQuestion || contradiction ? null : 'Provided the requested support.',
      };
    });
    await insertRows(
      client,
      'insert into public.tickets (ticket_number, customer_id, order_id, product_id, channel, category, subject, description, status, assigned_staff_id, created_at, resolved_at, resolution)',
      ticketRows,
      13,
    );

    const appointmentRows = Array.from({ length: counts.appointments }, (_, index) => ({
      customer_id: customerIds.get(customers[index % customers.length].code),
      staff_id: staffIds[index % staffIds.length],
      kind: fakerDE.helpers.arrayElement(['repair_dropoff', 'video_consultation', 'pickup']),
      starts_at: dateBetween(),
      status: fakerDE.helpers.arrayElement(['booked', 'done', 'cancelled', 'no_show']),
    }));
    await insertRows(
      client,
      'insert into public.appointments (customer_id, staff_id, kind, starts_at, status)',
      appointmentRows,
      5,
    );

    await client.query('commit');
    console.log(
      `Seeded NordHaus (${small ? 'small' : 'default'}): ${customers.length} customers, ${products.length} products, ${orders.length} orders, ${ticketRows.length} tickets, ${staffRows.length} staff, ${appointmentRows.length} appointments.`,
    );
    console.log('Next: npm run setup:nordhaus (re-creates the read-only access).');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

void seed().catch((error: unknown) => {
  console.error(`NordHaus seed failed: ${(error as Error).message}`);
  process.exitCode = 1;
});
