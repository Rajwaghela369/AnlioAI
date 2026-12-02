import type { ColumnFlag } from '@/lib/onboarding/supabase-types';
import type { DiscoveredSchema } from '@/lib/supabase/discovery';
import { CORE_ROLES, LOCKED_TYPES, type EntityType, type Field, type Ontology } from './schema';
import { buildSkeleton } from './skeleton';

/** A change that cannot be made; the message is shown to the designer agent. */
export class EditError extends Error {}

export type EditResult = { ontology: Ontology; note: string };
export type Role = (typeof CORE_ROLES)[number];
export type Privacy = Field['privacy'];
type Flags = Record<string, ColumnFlag>;

export function renameType(o: Ontology, args: { type: string; newName: string }): EditResult {
  const type = findType(o, args.type);
  const name = toTypeName(args.newName);
  if ((LOCKED_TYPES as readonly string[]).includes(name)) {
    throw new EditError(`${name} is a name the platform keeps for itself.`);
  }
  if (o.types.some((t) => t !== type && t.name === name)) {
    throw new EditError(`There is already a type called ${name}.`);
  }
  const swap = (n: string) => (n === type.name ? name : n);
  return {
    ontology: {
      ...withType(o, type, { ...type, name }),
      relations: o.relations.map((r) => ({ ...r, from: swap(r.from), to: swap(r.to) })),
    },
    note: `Renamed ${type.name} to ${name}; its links follow.`,
  };
}

export function setRole(o: Ontology, args: { type: string; role: Role | null }): EditResult {
  const type = findType(o, args.type);
  const role = args.role ?? undefined;
  let ontology = withType(o, type, { ...type, role });
  let note = role ? `${type.name} now has the ${role} role.` : `${type.name} has no role now.`;
  // Only one customer: the previous one loses the role.
  const previous = o.types.find((t) => t !== type && role === 'Customer' && t.role === 'Customer');
  if (previous) {
    ontology = withType(ontology, previous, { ...previous, role: undefined });
    note += ` ${previous.name} is no longer the customer.`;
  }
  return { ontology, note };
}

export function setDescription(
  o: Ontology,
  args: { type: string; description: string },
): EditResult {
  const type = findType(o, args.type);
  const description = args.description.trim();
  if (!description) throw new EditError('The description cannot be empty.');
  return {
    ontology: withType(o, type, { ...type, description }),
    note: `Updated the description of ${type.name}.`,
  };
}

export function removeType(o: Ontology, args: { type: string }): EditResult {
  const type = findType(o, args.type);
  if (o.types.length === 1) throw new EditError('The map needs at least one type.');
  const relations = o.relations.filter((r) => r.from !== type.name && r.to !== type.name);
  const dropped = o.relations.length - relations.length;
  return {
    ontology: { ...o, types: o.types.filter((t) => t !== type), relations },
    note: `Removed ${type.name}${dropped ? ` and its ${dropped} link(s)` : ''}. Its table is untouched.`,
  };
}

/** Adds a type for a table that is not on the map yet, with its links to types already there. */
export function addType(
  o: Ontology,
  args: { table: string },
  schema: DiscoveredSchema,
  flags: Flags,
): EditResult {
  if (o.types.some((t) => t.table === args.table)) {
    throw new EditError(`The table ${args.table} is already on the map.`);
  }
  const skeleton = buildSkeleton(schema, flags);
  const type = skeleton.types.find((t) => t.table === args.table);
  if (!type) {
    const free = skeleton.types.filter((t) => !o.types.some((m) => m.table === t.table));
    throw new EditError(
      `There is no readable table ${args.table}. Tables not on the map: ${free.map((t) => t.table).join(', ') || 'none'}.`,
    );
  }
  if (o.types.some((t) => t.name === type.name)) {
    throw new EditError(`There is already a type called ${type.name}; rename it first.`);
  }

  // Skeleton names → current names, so links reach renamed types.
  const tableOf = new Map(skeleton.types.map((t) => [t.name, t.table]));
  const current = new Map(o.types.map((t) => [t.table, t.name]));
  current.set(type.table, type.name);
  const links = skeleton.relations
    .filter((r) => r.from === type.name || r.to === type.name)
    .map((r) => ({
      ...r,
      from: current.get(tableOf.get(r.from)!),
      to: current.get(tableOf.get(r.to)!),
    }))
    .filter((r): r is typeof r & { from: string; to: string } => Boolean(r.from && r.to));

  return {
    ontology: { ...o, types: [...o.types, type], relations: [...o.relations, ...links] },
    note: `Added ${type.name} from the table ${type.table}${links.length ? ` with ${links.length} link(s)` : ''}.`,
  };
}

export function renameField(
  o: Ontology,
  args: { type: string; column: string; newName: string },
): EditResult {
  const type = findType(o, args.type);
  const field = findField(type, args.column);
  const name = args.newName.trim();
  if (!name) throw new EditError('The field name cannot be empty.');
  return {
    ontology: withField(o, type, field, { ...field, name }),
    note: `Renamed the field ${field.name} on ${type.name} to ${name}.`,
  };
}

export function removeField(o: Ontology, args: { type: string; column: string }): EditResult {
  const type = findType(o, args.type);
  const field = findField(type, args.column);
  if (type.fields.length === 1) throw new EditError(`${type.name} needs at least one field.`);
  const unset = (c: string | undefined) => (c === field.column ? undefined : c);
  return {
    ontology: withType(o, type, {
      ...type,
      fields: type.fields.filter((f) => f !== field),
      displayKey: unset(type.displayKey),
      dateColumn: unset(type.dateColumn),
    }),
    note: `Removed ${field.name} from ${type.name}; the support agent will not read it.`,
  };
}

export function addField(
  o: Ontology,
  args: { type: string; column: string },
  schema: DiscoveredSchema,
  flags: Flags,
): EditResult {
  const type = findType(o, args.type);
  if (type.fields.some((f) => f.column === args.column)) {
    throw new EditError(`${type.name} already has the field ${args.column}.`);
  }
  const fromDb = buildSkeleton(schema, flags).types.find((t) => t.table === type.table);
  const field = fromDb?.fields.find((f) => f.column === args.column);
  if (!field) {
    const free = fromDb?.fields.filter((f) => !type.fields.some((m) => m.column === f.column));
    throw new EditError(
      `${type.table} has no usable column ${args.column} (keys and link columns are not fields). Columns not on the map: ${free?.map((f) => f.column).join(', ') || 'none'}.`,
    );
  }
  return {
    ontology: withType(o, type, { ...type, fields: [...type.fields, field] }),
    note: `Added ${field.name} to ${type.name} (${field.privacy}).`,
  };
}

export function setPrivacy(
  o: Ontology,
  args: { type: string; column: string; privacy: Privacy },
  flags: Flags,
): EditResult {
  const type = findType(o, args.type);
  const field = findField(type, args.column);
  if (flags[`${type.table}.${field.column}`] === 'sensitive' && args.privacy !== 'sensitive') {
    throw new EditError(
      `${field.name} was marked sensitive when the database was connected. Only the owner can change that, in step 1.`,
    );
  }
  return {
    ontology: withField(o, type, field, { ...field, privacy: args.privacy }),
    note: `${type.name}.${field.name} is now ${args.privacy}.`,
  };
}

export function addRelation(
  o: Ontology,
  args: { from: string; to: string; column: string; name: string },
  schema: DiscoveredSchema,
): EditResult {
  const from = findType(o, args.from);
  const to = findType(o, args.to);
  const table = schema.tables.find((t) => t.name === from.table);
  if (!table?.columns.some((c) => c.name === args.column)) {
    throw new EditError(`${from.table} has no column ${args.column} to link with.`);
  }
  const name = toRelationName(args.name);
  if (o.relations.some((r) => r.from === from.name && r.name === name)) {
    throw new EditError(`${from.name} already has a link called ${name}.`);
  }
  return {
    ontology: {
      ...o,
      relations: [...o.relations, { name, from: from.name, to: to.name, column: args.column }],
    },
    note: `Linked ${from.name} to ${to.name} as "${name}" through ${args.column}.`,
  };
}

export function removeRelation(o: Ontology, args: { from: string; name: string }): EditResult {
  const relation = findRelation(o, args.from, args.name);
  return {
    ontology: { ...o, relations: o.relations.filter((r) => r !== relation) },
    note: `Removed the link ${relation.from} ${relation.name} ${relation.to}.`,
  };
}

export function renameRelation(
  o: Ontology,
  args: { from: string; name: string; newName: string },
): EditResult {
  const relation = findRelation(o, args.from, args.name);
  const name = toRelationName(args.newName);
  return {
    ontology: {
      ...o,
      relations: o.relations.map((r) => (r === relation ? { ...r, name } : r)),
    },
    note: `Renamed the link ${relation.name} to ${name}.`,
  };
}

export function setBusiness(
  o: Ontology,
  args: { name?: string | null; description?: string | null },
): EditResult {
  const name = args.name?.trim() || o.business.name;
  const description = args.description?.trim() || o.business.description;
  return {
    ontology: { ...o, business: { ...o.business, name, description } },
    note: 'Updated the business name and description.',
  };
}

function findType(o: Ontology, name: string): EntityType {
  const wanted = name.replace(/\s+/g, '').toLowerCase();
  const type = o.types.find(
    (t) => t.name.toLowerCase() === wanted || t.table.toLowerCase() === name.toLowerCase(),
  );
  if (!type) {
    throw new EditError(
      `There is no type called ${name}. Types: ${o.types.map((t) => t.name).join(', ')}.`,
    );
  }
  return type;
}

function findField(type: EntityType, column: string): Field {
  const wanted = column.toLowerCase();
  const field = type.fields.find((f) => f.column === wanted || f.name.toLowerCase() === wanted);
  if (!field) {
    throw new EditError(
      `${type.name} has no field ${column}. Fields: ${type.fields.map((f) => f.column).join(', ')}.`,
    );
  }
  return field;
}

function findRelation(o: Ontology, from: string, name: string) {
  const type = findType(o, from);
  const relation = o.relations.find((r) => r.from === type.name && r.name === toRelationName(name));
  if (!relation) {
    const links = o.relations.filter((r) => r.from === type.name).map((r) => r.name);
    throw new EditError(
      `${type.name} has no link called ${name}. Its links: ${links.join(', ') || 'none'}.`,
    );
  }
  return relation;
}

function withType(o: Ontology, type: EntityType, next: EntityType): Ontology {
  return { ...o, types: o.types.map((t) => (t === type ? next : t)) };
}

function withField(o: Ontology, type: EntityType, field: Field, next: Field): Ontology {
  return withType(o, type, { ...type, fields: type.fields.map((f) => (f === field ? next : f)) });
}

/** "visa case" → VisaCase */
function toTypeName(raw: string): string {
  const name = raw
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join('');
  if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
    throw new EditError('A type name must start with a letter and use only letters and digits.');
  }
  return name;
}

/** "belongs to" → belongs_to */
function toRelationName(raw: string): string {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!name) throw new EditError('A link name needs at least one letter.');
  return name;
}
