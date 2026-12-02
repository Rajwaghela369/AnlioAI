import { z } from 'zod';

/** Roles our generic tools understand, whatever the business calls its types. */
export const CORE_ROLES = [
  'Customer',
  'Subject',
  'Product',
  'Staff',
  'Appointment',
  'Document',
  'Payment',
  'Policy',
  'Ticket',
] as const;

/** Our own memory types; always present, never part of a client's design. */
export const LOCKED_TYPES = ['Conversation', 'Decision', 'Preference', 'Insight'] as const;

const name = z.string().regex(/^[A-Z][A-Za-z0-9]*$/, 'PascalCase type name');
const column = z.string().regex(/^[a-z_][a-z0-9_]*$/, 'snake_case column name');

export const fieldSchema = z.object({
  name: z.string().min(1),
  column,
  type: z.enum(['text', 'number', 'money', 'date', 'datetime', 'boolean', 'enum']),
  description: z.string().optional(),
  /** personal: masked before tracing and reports; sensitive: never read at all. */
  privacy: z.enum(['normal', 'personal', 'sensitive']).default('normal'),
});

export const entityTypeSchema = z.object({
  name,
  role: z.enum(CORE_ROLES).optional(),
  description: z.string().min(1),
  table: column,
  key: column,
  /** Human-facing ID, e.g. `customer_code` → "C-0012". Defaults to `key`. */
  displayKey: column.optional(),
  /** Column that dates a record, for `observedAt`. */
  dateColumn: column.optional(),
  fields: z.array(fieldSchema).min(1),
});

/** A foreign key: `from.column` points at `to.key`. */
export const relationSchema = z.object({
  name: z.string().regex(/^[a-z][a-z_]*$/, 'snake_case relation name'),
  from: name,
  to: name,
  column,
  description: z.string().optional(),
});

export const ontologySchema = z
  .object({
    version: z.number().int().positive(),
    business: z.object({
      name: z.string().min(1),
      description: z.string().min(1),
      language: z.enum(['en', 'de']).default('en'),
    }),
    types: z.array(entityTypeSchema).min(1),
    relations: z.array(relationSchema),
  })
  .superRefine((o, ctx) => {
    const names = new Set(o.types.map((t) => t.name));
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });

    if (names.size !== o.types.length) issue('Type names must be unique');
    for (const locked of LOCKED_TYPES) {
      if (names.has(locked)) issue(`${locked} is a locked platform type`);
    }
    for (const role of ['Customer', 'Subject'] as const) {
      if (!o.types.some((t) => t.role === role)) issue(`Some type must have the ${role} role`);
    }
    if (o.types.filter((t) => t.role === 'Customer').length > 1) {
      issue('Only one type can have the Customer role');
    }
    for (const r of o.relations) {
      if (!names.has(r.from)) issue(`Relation ${r.name}: unknown type ${r.from}`);
      if (!names.has(r.to)) issue(`Relation ${r.name}: unknown type ${r.to}`);
    }
  });

export type Field = z.infer<typeof fieldSchema>;
export type EntityType = z.infer<typeof entityTypeSchema>;
export type Relation = z.infer<typeof relationSchema>;
export type Ontology = z.infer<typeof ontologySchema>;
export type CoreRole = (typeof CORE_ROLES)[number];
