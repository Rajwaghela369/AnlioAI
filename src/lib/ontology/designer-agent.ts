import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { createAgent, tool } from 'langchain';
import { z } from 'zod';
import { platformModel, traced } from '@/lib/agents/model';
import { HttpError } from '@/lib/api/http';
import { withRetries } from '@/lib/agents/structured';
import type { ChatTurn } from '@/lib/onboarding/ontology-types';
import type { ColumnFlag } from '@/lib/onboarding/supabase-types';
import type { DiscoveredSchema } from '@/lib/supabase/discovery';
import * as edit from './edit';
import { CORE_ROLES, type Ontology } from './schema';

const INSTRUCTIONS = `You are the map designer for a business owner who is setting up an AI support agent.
The map (ontology) lists the kinds of things in their business (types), their fields and the links
between them. It was built from the owner's own database.

Change the map only by calling tools: one call per change, several calls when they ask for several.
Then reply in 1–3 short sentences of plain text (no markdown): what you changed, or why not.
No technical jargon.
Reply in the language the owner writes in.

Rules:
- Only tables and columns that exist can be used; you cannot invent data. Say so when something is missing.
- Roles: exactly one Customer (the person who contacts support) and at least one Subject (what they ask
  about most). Others: Product, Staff, Appointment, Document, Payment, Policy (rules, FAQ, knowledge), Ticket.
- Never make a field that was marked sensitive in step 1 less private; tell the owner to change it in step 1.
- When the owner asks for a change, make it, even if the current map also seems right; the owner decides.
- If a request is unclear, ask one short question instead of guessing. If they only ask a question, answer
  it without changing anything.
- A tool answer starting with "Not done" means nothing changed; explain why in plain words.`;

const HISTORY_TURNS = 10;

type Table = { name: string; columns: { name: string; flag: ColumnFlag }[] };

export type DesignerInput = {
  ontology: Ontology;
  chat: ChatTurn[];
  message: string;
  /** Tables and columns from step 1, used to tell the agent what else exists. */
  tables: Table[];
  flags: Record<string, ColumnFlag>;
  /** Read only when a change needs the database structure (adding a type, field or link). */
  loadSchema: () => Promise<DiscoveredSchema>;
};

export type DesignerResult = { ontology: Ontology; reply: string; changes: number };

/** Live updates while the designer works: reply text as it is written, and each applied change. */
export type DesignerEvents = { onText: (text: string) => void; onChange: (note: string) => void };

export async function runDesigner(
  workspaceId: string,
  input: DesignerInput,
  events: DesignerEvents,
): Promise<DesignerResult> {
  let schema: Promise<DiscoveredSchema> | undefined;
  const loadSchema = () => (schema ??= input.loadSchema());

  return withRetries(
    'designer',
    workspaceId,
    { chars: input.message.length, turns: input.chat.length },
    async (signal) => {
      // Every attempt starts again from the saved map.
      const state = { ontology: input.ontology, changes: 0 };
      let streamed = false;
      const agent = createAgent({
        model: platformModel({ effort: 'low' }),
        tools: designerTools(state, input.flags, loadSchema, (note) => {
          streamed = true;
          events.onChange(note);
        }),
        systemPrompt: `${INSTRUCTIONS}\n\n${describeMap(input.ontology, input.tables)}`,
      });
      const history = input.chat.slice(-HISTORY_TURNS).map((turn) => ({
        role: turn.role === 'owner' ? ('user' as const) : ('assistant' as const),
        content: turn.text,
      }));
      let messages: BaseMessage[] = [];
      try {
        const stream = await agent.stream(
          { messages: [...history, { role: 'user', content: input.message }] },
          {
            ...traced('ontology-designer', workspaceId),
            recursionLimit: 25,
            signal,
            streamMode: ['messages', 'values'],
          },
        );
        for await (const [mode, payload] of stream as AsyncIterable<[string, unknown]>) {
          if (mode === 'values') {
            messages = (payload as { messages: BaseMessage[] }).messages;
            continue;
          }
          const [chunk] = payload as [BaseMessage];
          const text = AIMessageChunk.isInstance(chunk) ? chunk.text : '';
          if (text) {
            streamed = true;
            events.onText(text);
          }
        }
      } catch (error) {
        // Text already on screen cannot be taken back, so no silent retry after that point.
        if (streamed)
          throw new HttpError(502, 'The reply was cut off. Please send your message again.');
        throw error;
      }
      const last = messages.at(-1);
      const reply =
        last && AIMessage.isInstance(last) && last.text.trim()
          ? last.text.trim()
          : state.changes
            ? 'Done.'
            : 'I could not work out what to change. Could you say it another way?';
      return {
        value: { ontology: state.ontology, reply, changes: state.changes },
        messages,
      };
    },
  );
}

function designerTools(
  state: { ontology: Ontology; changes: number },
  flags: Record<string, ColumnFlag>,
  loadSchema: () => Promise<DiscoveredSchema>,
  onChange: (note: string) => void,
) {
  // The model may call several tools at once; edits run one after another so none is lost.
  let queue: Promise<unknown> = Promise.resolve();

  /** Applies one edit to the working copy; a refused edit becomes a "Not done" answer. */
  function apply(change: (o: Ontology) => edit.EditResult | Promise<edit.EditResult>) {
    const run = queue.then(async () => {
      try {
        const result = await change(state.ontology);
        state.ontology = result.ontology;
        state.changes++;
        onChange(result.note);
        return result.note;
      } catch (error) {
        if (error instanceof edit.EditError) return `Not done: ${error.message}`;
        throw error;
      }
    });
    queue = run.catch(() => undefined);
    return run;
  }

  const type = z.string().describe('Type name as shown on the map');
  const column = z.string().describe('Column name, e.g. date_of_birth');
  return [
    tool((a) => apply((o) => edit.renameType(o, a)), {
      name: 'rename_type',
      description: 'Rename a type.',
      schema: z.object({ type, newName: z.string() }),
    }),
    tool((a) => apply((o) => edit.setRole(o, a)), {
      name: 'set_role',
      description: 'Give a type a role, or null to remove it. A new Customer replaces the old one.',
      schema: z.object({ type, role: z.enum(CORE_ROLES).nullable() }),
    }),
    tool((a) => apply((o) => edit.setDescription(o, a)), {
      name: 'set_description',
      description: 'Replace the one-sentence description of a type.',
      schema: z.object({ type, description: z.string() }),
    }),
    tool((a) => apply((o) => edit.removeType(o, a)), {
      name: 'remove_type',
      description: 'Take a type (and its links) off the map. The table itself is not touched.',
      schema: z.object({ type }),
    }),
    tool((a) => apply(async (o) => edit.addType(o, a, await loadSchema(), flags)), {
      name: 'add_type',
      description: 'Put a table that is not on the map yet onto it, with its links.',
      schema: z.object({ table: z.string() }),
    }),
    tool((a) => apply((o) => edit.renameField(o, a)), {
      name: 'rename_field',
      description: 'Change the display name of a field.',
      schema: z.object({ type, column, newName: z.string() }),
    }),
    tool((a) => apply((o) => edit.removeField(o, a)), {
      name: 'remove_field',
      description: 'Remove a field so the support agent never reads it.',
      schema: z.object({ type, column }),
    }),
    tool((a) => apply(async (o) => edit.addField(o, a, await loadSchema(), flags)), {
      name: 'add_field',
      description: 'Add a column of the type’s table as a field.',
      schema: z.object({ type, column }),
    }),
    tool((a) => apply((o) => edit.setPrivacy(o, a, flags)), {
      name: 'set_privacy',
      description:
        'normal: used freely; personal: masked in traces and reports; sensitive: never read.',
      schema: z.object({ type, column, privacy: z.enum(['normal', 'personal', 'sensitive']) }),
    }),
    tool((a) => apply(async (o) => edit.addRelation(o, a, await loadSchema())), {
      name: 'add_link',
      description: 'Link two types through a column of the first type’s table.',
      schema: z.object({ from: type, to: type, column, name: z.string() }),
    }),
    tool((a) => apply((o) => edit.removeRelation(o, a)), {
      name: 'remove_link',
      description: 'Remove a link, named by its starting type and link name.',
      schema: z.object({ from: type, name: z.string() }),
    }),
    tool((a) => apply((o) => edit.renameRelation(o, a)), {
      name: 'rename_link',
      description: 'Rename a link, e.g. belongs_to_student → applied_by.',
      schema: z.object({ from: type, name: z.string(), newName: z.string() }),
    }),
    tool((a) => apply((o) => edit.setBusiness(o, a)), {
      name: 'set_business',
      description: 'Change the business name and/or its 1–2 sentence description.',
      schema: z.object({ name: z.string().nullable(), description: z.string().nullable() }),
    }),
  ];
}

/** The current map as compact text for the agent; values never leave the database. */
function describeMap(o: Ontology, tables: Table[]): string {
  const lines = [`Current map for "${o.business.name}": ${o.business.description}`, 'Types:'];
  for (const t of o.types) {
    const fields = t.fields.map(
      (f) => `${f.column}${f.privacy === 'normal' ? '' : ` (${f.privacy})`}`,
    );
    const used = new Set([t.key, ...t.fields.map((f) => f.column)]);
    const unused = tables
      .find((table) => table.name === t.table)
      ?.columns.filter((c) => !used.has(c.name) && !c.name.endsWith('_id'))
      .map((c) => c.name);
    lines.push(
      `- ${t.name}${t.role ? ` [${t.role}]` : ''} (table ${t.table}): ${t.description}`,
      `  fields: ${fields.join(', ')}${unused?.length ? `; columns not used: ${unused.join(', ')}` : ''}`,
    );
  }
  lines.push('Links:');
  for (const r of o.relations) lines.push(`- ${r.from} ${r.name} ${r.to} (column ${r.column})`);
  const onMap = new Set(o.types.map((t) => t.table));
  const free = tables.filter((t) => !onMap.has(t.name)).map((t) => t.name);
  lines.push(`Tables not on the map: ${free.join(', ') || 'none'}.`);
  return lines.join('\n');
}
