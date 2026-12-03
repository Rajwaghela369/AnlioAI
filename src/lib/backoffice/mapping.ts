import { HttpError } from '@/lib/api/http';
import type { DatabaseInfo, MappingChoices } from '@/lib/onboarding/back-office-types';
import {
  COMPATIBLE,
  CONTRACT,
  CONTRACT_KEYS,
  contractFields,
  STATUSES,
  type ContractKey,
} from './contract';
import { propertyFor } from './notion';

type FieldRef = { name: string; type: string };

export type PartPlan =
  | { key: ContractKey; mode: 'create' }
  | {
      key: ContractKey;
      mode: 'map';
      db: DatabaseInfo;
      fields: Record<string, FieldRef | null>;
      /** Properties to add to their database (only with the owner's approval). */
      add: Record<string, unknown>;
      statuses: Record<string, string>;
    };

/** Checks the owner's choices against what is really in their Notion; plain 400s otherwise. */
export function planMapping(
  choices: MappingChoices,
  databases: DatabaseInfo[],
  addMissing: boolean,
): PartPlan[] {
  const used = new Set<string>();
  return CONTRACT_KEYS.map((key) => {
    const choice = choices[key];
    if (!choice.databaseId) return { key, mode: 'create' as const };
    const db = databases.find((d) => d.id === choice.databaseId);
    if (!db) {
      throw new HttpError(
        400,
        'A database you picked is no longer in your page. Refresh and try again.',
      );
    }
    if (used.has(db.id)) {
      throw new HttpError(400, `${db.title} is picked twice. Use each database for one part only.`);
    }
    used.add(db.id);
    return planPart(key, db, choice.fields, choice.statuses, addMissing);
  });
}

function planPart(
  key: ContractKey,
  db: DatabaseInfo,
  picks: Record<string, string | null>,
  statusPicks: Record<string, string | null>,
  addMissing: boolean,
): PartPlan {
  const fields: Record<string, FieldRef | null> = {};
  const add: Record<string, unknown> = {};
  const taken = new Set<string>();
  const names = new Set(db.fields.map((f) => f.name));

  for (const [ours, spec] of contractFields(key)) {
    let theirs = picks[ours] ?? null;
    if (!theirs && spec.kind === 'title')
      theirs = db.fields.find((f) => f.type === 'title')?.name ?? null;

    if (theirs) {
      const field = db.fields.find((f) => f.name === theirs);
      if (!field || !COMPATIBLE[spec.kind].includes(field.type)) {
        throw new HttpError(
          400,
          `In ${db.title}, "${theirs}" cannot hold ${spec.label}. Pick another field.`,
        );
      }
      if (taken.has(field.name)) {
        throw new HttpError(400, `In ${db.title}, "${field.name}" is picked for two fields.`);
      }
      taken.add(field.name);
      fields[ours] = { name: field.name, type: field.type };
      continue;
    }
    if (spec.required && !addMissing) {
      throw new HttpError(
        400,
        `${CONTRACT[key].title} needs a ${spec.label} field. Pick one in ${db.title}, or tick "Add missing fields".`,
      );
    }
    if (!addMissing) {
      fields[ours] = null;
      continue;
    }
    const name = names.has(spec.label) ? `${spec.label} (Anlio)` : spec.label;
    names.add(name);
    add[name] = propertyFor(spec);
    fields[ours] = { name, type: COMPATIBLE[spec.kind][0] };
  }

  const statusField = fields.status;
  const statuses = statusField ? planStatuses(db, statusField, statusPicks, addMissing, add) : {};
  return { key, mode: 'map', db, fields, add, statuses };
}

/** Every one of our statuses must map to one of their options, or be added (select fields only). */
function planStatuses(
  db: DatabaseInfo,
  field: FieldRef,
  picks: Record<string, string | null>,
  addMissing: boolean,
  add: Record<string, unknown>,
): Record<string, string> {
  if (add[field.name]) return Object.fromEntries(STATUSES.map((s) => [s, s]));

  const options = db.fields.find((f) => f.name === field.name)?.options ?? [];
  const statuses: Record<string, string> = {};
  const missing: string[] = [];
  for (const status of STATUSES) {
    const theirs = picks[status] ?? (options.includes(status) ? status : null);
    if (theirs && !options.includes(theirs)) {
      throw new HttpError(
        400,
        `"${theirs}" is not a value of ${field.name}. Refresh and try again.`,
      );
    }
    if (theirs) statuses[status] = theirs;
    else missing.push(status);
  }
  if (missing.length === 0) return statuses;

  if (field.type === 'status' || !addMissing) {
    throw new HttpError(
      400,
      field.type === 'status'
        ? `Add these values to ${field.name} in Notion, then try again: ${missing.join(', ')}.`
        : `Pick a value of ${field.name} for ${missing.join(', ')}, or tick "Add missing fields".`,
    );
  }
  add[field.name] = {
    select: { options: [...options, ...missing].map((name) => ({ name })) },
  };
  for (const status of missing) statuses[status] = status;
  return statuses;
}

/** Keeps only the AI's picks that are real and compatible; everything else becomes "not picked". */
export function cleanChoices(raw: MappingChoices, databases: DatabaseInfo[]): MappingChoices {
  const used = new Set<string>();
  const clean = {} as MappingChoices;
  for (const key of CONTRACT_KEYS) {
    const choice = raw[key];
    const db = databases.find((d) => d.id === choice?.databaseId && !used.has(d.id));
    if (!db) {
      clean[key] = { databaseId: null, fields: {}, statuses: {} };
      continue;
    }
    used.add(db.id);
    const taken = new Set<string>();
    const fields: Record<string, string | null> = {};
    for (const [ours, spec] of contractFields(key)) {
      const field = db.fields.find((f) => f.name === choice.fields[ours]);
      const ok = field && COMPATIBLE[spec.kind].includes(field.type) && !taken.has(field.name);
      fields[ours] = ok ? field.name : null;
      if (ok) taken.add(field.name);
    }
    const options = db.fields.find((f) => f.name === fields.status)?.options ?? [];
    const statuses: Record<string, string | null> = {};
    for (const status of STATUSES) {
      const theirs = choice.statuses[status];
      statuses[status] = theirs && options.includes(theirs) ? theirs : null;
    }
    clean[key] = { databaseId: db.id, fields, statuses };
  }
  return clean;
}
