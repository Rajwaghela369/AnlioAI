import { HttpError } from '@/lib/api/http';
import type { Ledger } from '@/lib/decisions/types';
import { columnsFor } from '@/lib/engine/read';
import type { EntityType, Ontology, Relation } from '@/lib/ontology/schema';
import {
  openReadOnlySession,
  withReadOnlyClient,
  type ReadOnlySession,
} from '@/lib/supabase/client';
import type { Persona } from './types';

type Row = Record<string, unknown>;

const MAX_RECORDS = 20;
const MAX_PERSONAS = 50;
/** Types any customer may read, e.g. products and policies. */
const PUBLIC_ROLES = new Set(['Product', 'Policy']);

function quote(identifier: string): string {
  return `"${identifier.split('"').join('""')}"`;
}

/** Everything this customer may see, read once per turn: their records and the public ones. */
export type Snapshot = { own: Record<string, RecordView[]>; public: Record<string, RecordView[]> };

/** The column customers know a record by: the map's display key, else a `code` field, else the key. */
function codeColumnOf(type: EntityType): string {
  const code = type.fields.find((f) => f.column === 'code' && f.privacy === 'normal');
  return type.displayKey ?? code?.column ?? type.key;
}

/** How a link to this type is shown: its code, or its name when it only has a database id. */
function labelColumnOf(type: EntityType): string {
  const code = codeColumnOf(type);
  const name = type.fields.find((f) => f.column === 'name' && f.privacy === 'normal');
  return code === type.key && name ? name.column : code;
}

/** One record as the agent sees it: its code, date and normal fields by their names. */
export type RecordView = {
  type: string;
  code: string;
  date?: string;
  fields: Record<string, unknown>;
};

/**
 * Reads the persona's own records through the map. Every query is ours and parameterised, is
 * scoped to this customer, and returns only normal fields. Everything read lands in the ledger.
 */
export class CustomerData {
  readonly customerType: EntityType;
  private session: ReadOnlySession;

  constructor(
    private ontology: Ontology,
    dbUrl: string,
    /** The Customer record's key value (not its display code). */
    private customerKey: string,
    private ledger: Ledger,
  ) {
    const type = ontology.types.find((t) => t.role === 'Customer');
    if (!type) throw new HttpError(409, 'Your map has no Customer type.');
    this.customerType = type;
    this.session = openReadOnlySession(dbUrl);
  }

  /** Releases the turn's database connection. */
  close(): Promise<void> {
    return this.session.close();
  }

  /** Types this customer has records of. */
  ownTypes(): EntityType[] {
    return this.ontology.types.filter(
      (t) => t.role && t.role !== 'Customer' && t.role !== 'Staff' && this.pathFor(t),
    );
  }

  /** Types any customer may look up. */
  publicTypes(): EntityType[] {
    return this.ontology.types.filter((t) => t.role && PUBLIC_ROLES.has(t.role));
  }

  async profile(): Promise<RecordView> {
    const [row] = await this.query(this.customerType, null, 1);
    if (!row) throw new HttpError(404, 'This customer was not found.');
    return this.view(this.customerType, row);
  }

  async records(typeName: string): Promise<RecordView[]> {
    const type = this.typeNamed(typeName);
    if (!this.pathFor(type)) {
      throw new HttpError(403, `${type.name} records are not linked to a customer.`);
    }
    const rows = await this.query(type, null, MAX_RECORDS);
    return rows.map((row) => this.view(type, row));
  }

  /** One record by its code: the customer's own, or a public one (product, policy). */
  async record(typeName: string, code: string): Promise<RecordView | null> {
    const type = this.typeNamed(typeName);
    if (!this.pathFor(type) && !PUBLIC_ROLES.has(type.role ?? '')) {
      throw new HttpError(403, `${type.name} records cannot be looked up here.`);
    }
    const [row] = await this.query(type, code, 1);
    return row ? this.view(type, row) : null;
  }

  async snapshot(): Promise<Snapshot> {
    const snapshot: Snapshot = { own: {}, public: {} };
    for (const type of this.ownTypes()) snapshot.own[type.name] = await this.records(type.name);
    for (const type of this.publicTypes()) {
      const rows = await this.query(type, null, MAX_RECORDS);
      snapshot.public[type.name] = rows.map((row) => this.view(type, row));
    }
    return snapshot;
  }

  /** Finds a code among the customer's own records of any type. */
  async findOwned(code: string): Promise<RecordView | null> {
    for (const type of this.ownTypes()) {
      const [row] = await this.query(type, code, 1);
      if (row) return this.view(type, row);
    }
    return null;
  }

  /** Finds a code among public records (products, policies), e.g. the package a refund is about. */
  async findPublic(code: string): Promise<RecordView | null> {
    for (const type of this.publicTypes()) {
      const [row] = await this.query(type, code, 1);
      if (row) return this.view(type, row);
    }
    return null;
  }

  /** Relations from a type to the Customer type, at most two hops; [] for the Customer itself. */
  private pathFor(type: EntityType): Relation[] | null {
    if (type.name === this.customerType.name) return [];
    const from = (name: string) => this.ontology.relations.filter((r) => r.from === name);
    for (const first of from(type.name)) {
      if (first.to === this.customerType.name) return [first];
      const second = from(first.to).find((r) => r.to === this.customerType.name);
      if (second) return [first, second];
    }
    return null;
  }

  private async query(type: EntityType, code: string | null, limit: number): Promise<Row[]> {
    // Each link is read as the linked record's code or name, e.g. has_package → PREMIUM.
    const links = this.linksOf(type);
    const columns = [
      ...columnsFor(type, this.ontology).map((c) => `t.${quote(c)}`),
      ...links.map((link, i) => `l${i}.${quote(labelColumnOf(link.target))} as "link_${i}"`),
    ].join(', ');
    const params: unknown[] = [];
    const where: string[] = [];
    let join = links
      .map(
        (link, i) =>
          `left join public.${quote(link.target.table)} l${i} on t.${quote(link.relation.column)} = l${i}.${quote(link.target.key)}`,
      )
      .join(' ');

    const path = this.pathFor(type);
    if (path) {
      params.push(this.customerKey);
      if (path.length === 0) where.push(`t.${quote(type.key)}::text = $1`);
      if (path.length === 1) where.push(`t.${quote(path[0].column)}::text = $1`);
      if (path.length === 2) {
        const middle = this.typeNamed(path[0].to);
        join += ` join public.${quote(middle.table)} m on t.${quote(path[0].column)} = m.${quote(middle.key)}`;
        where.push(`m.${quote(path[1].column)}::text = $1`);
      }
    }
    if (code !== null) {
      params.push(code);
      where.push(`t.${quote(codeColumnOf(type))}::text = $${params.length}`);
    }
    const order = type.dateColumn
      ? `t.${quote(type.dateColumn)} desc nulls last`
      : `t.${quote(type.key)}`;
    const text = [
      `select ${columns} from public.${quote(type.table)} t ${join}`,
      where.length ? `where ${where.join(' and ')}` : '',
      `order by ${order} limit ${limit}`,
    ].join(' ');
    return this.session.query<Row>(text, params);
  }

  private view(type: EntityType, row: Row): RecordView {
    const code = String(row[codeColumnOf(type)]);
    const fields: Record<string, unknown> = {};
    for (const field of type.fields.filter((f) => f.privacy === 'normal')) {
      const raw = row[field.column];
      if (raw === null || raw === undefined) continue;
      const value = field.type === 'number' || field.type === 'money' ? Number(raw) : plain(raw);
      fields[field.name] = value;
      this.ledger[`${type.table}:${code}.${field.column}`] = value;
    }
    this.linksOf(type).forEach((link, i) => {
      const linked = row[`link_${i}`];
      if (linked === null || linked === undefined) return;
      fields[link.relation.name] = `${link.target.name} ${linked}`;
      this.ledger[`${type.table}:${code}.${link.relation.name}`] = String(linked);
    });
    const date = type.dateColumn ? plain(row[type.dateColumn]) : null;
    if (date !== null) this.ledger[`${type.table}:${code}.${type.dateColumn}`] = date;
    return { type: type.name, code, ...(date !== null ? { date: String(date) } : {}), fields };
  }

  private linksOf(type: EntityType) {
    return this.ontology.relations
      .filter((r) => r.from === type.name)
      .map((relation) => ({ relation, target: this.typeNamed(relation.to) }));
  }

  private typeNamed(name: string): EntityType {
    const wanted = name.toLowerCase();
    const type = this.ontology.types.find(
      (t) => t.name.toLowerCase() === wanted || t.table.toLowerCase() === wanted,
    );
    if (!type) throw new HttpError(404, `There is no record type called ${name}.`);
    return type;
  }
}

/** Customers the owner can play. The owner sees their own data here; the AI never does. */
export async function listPersonas(ontology: Ontology, dbUrl: string): Promise<Persona[]> {
  const type = ontology.types.find((t) => t.role === 'Customer');
  if (!type) throw new HttpError(409, 'Your map has no Customer type.');
  const codeColumn = type.displayKey ?? type.key;
  const nameColumns = type.fields
    .filter((f) => f.privacy !== 'sensitive' && f.type === 'text' && /name/i.test(f.column))
    .slice(0, 2)
    .map((f) => f.column);
  const columns = [...new Set([type.key, codeColumn, ...nameColumns])].map(quote).join(', ');
  const text = `select ${columns} from public.${quote(type.table)} order by ${quote(codeColumn)} limit ${MAX_PERSONAS}`;
  const rows = await withReadOnlyClient(dbUrl, async (client) => {
    const result = await client.query<Row>(text);
    return result.rows;
  });
  return rows.map((row) => {
    const code = String(row[codeColumn]);
    const name = nameColumns
      .map((c) => row[c])
      .filter(Boolean)
      .join(' ');
    return { key: `${type.table}:${row[type.key]}`, code, label: name ? `${code} ${name}` : code };
  });
}

/** The persona's Customer record key from `<table>:<key>`, checked against the map. */
export function customerKeyOf(ontology: Ontology, personaKey: string): string {
  const type = ontology.types.find((t) => t.role === 'Customer');
  const prefix = `${type?.table}:`;
  if (!type || !personaKey.startsWith(prefix) || personaKey.length === prefix.length) {
    throw new HttpError(400, 'Pick a customer from the list.');
  }
  return personaKey.slice(prefix.length);
}

function plain(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}
