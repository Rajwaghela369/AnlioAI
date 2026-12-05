import { tool } from 'langchain';
import { z } from 'zod';
import { HttpError } from '@/lib/api/http';
import { REQUEST_TYPES } from '@/lib/backoffice/contract';
import { recall, recallText } from '@/lib/cognee/client';
import { brainFor } from '@/lib/cognee/connection';
import { customerTag, datasetNameFor } from '@/lib/engine/dataset';
import { logger } from '@/lib/logging/logger';
import type { TurnContext } from './context';
import type { RecordView } from './customer-data';
import { myRequests, startRequest } from './requests';
import { noteMissingInfo } from './signals';
import type { CaseType } from './types';

const MAX_BRAIN_CHARS = 1500;

/** The tools a case type may use. Only request cases can act, and only through start_request. */
const ACT = [
  'my_profile',
  'my_records',
  'record',
  'my_requests',
  'ask_brain',
  'start_request',
  'note_missing_info',
];

const ALLOWED: Record<CaseType, string[]> = {
  inform: ['my_profile', 'record', 'ask_brain', 'note_missing_info'],
  qualify: ['my_profile', 'my_records', 'record', 'ask_brain', 'note_missing_info'],
  schedule: ACT,
  status: ['my_profile', 'my_records', 'record', 'my_requests', 'ask_brain', 'note_missing_info'],
  request: ACT,
  problem: ACT,
  hand_over: ['my_profile', 'start_request'],
};

export function toolsFor(ctx: TurnContext) {
  const own = ctx.data.ownTypes().map((t) => t.name);
  const lookup = [...own, ...ctx.data.publicTypes().map((t) => t.name)];
  const all = [
    tool(() => run(ctx, 'my_profile', async () => recordsOf(await ctx.data.profile())), {
      name: 'my_profile',
      description: "The customer's own profile.",
      schema: z.object({}),
    }),
    tool(
      ({ type }) =>
        run(ctx, 'my_records', async () => recordsOf(...(await ctx.data.records(type)))),
      {
        name: 'my_records',
        description: "The customer's own records of one type, newest first (up to 20).",
        schema: z.object({ type: z.enum(nonEmpty(own)) }),
      },
    ),
    tool(
      ({ type, code }) =>
        run(ctx, 'record', async () => {
          const record = await ctx.data.record(type, code);
          return record ? recordsOf(record) : { text: `No ${type} ${code} was found.` };
        }),
      {
        name: 'record',
        description: 'One record by its code: their own record, or a product or policy.',
        schema: z.object({ type: z.enum(nonEmpty(lookup)), code: z.string().min(1) }),
      },
    ),
    tool(({ question }) => run(ctx, 'ask_brain', () => askBrain(ctx, question)), {
      name: 'ask_brain',
      description:
        "Ask the business's knowledge and this customer's history in plain words, e.g. a policy or what happened before.",
      schema: z.object({ question: z.string().min(3).max(300) }),
    }),
    tool(
      () =>
        run(ctx, 'my_requests', async () => ({
          text: JSON.stringify(await myRequests(ctx)),
        })),
      {
        name: 'my_requests',
        description: 'Status of requests this customer started before, and the outcome when done.',
        schema: z.object({}),
      },
    ),
    tool(
      (input) =>
        run(ctx, 'start_request', async () => {
          const result = await startRequest(ctx, input);
          return { text: JSON.stringify(result) };
        }),
      {
        name: 'start_request',
        description:
          'Pass something the customer wants done (refund, approval, complaint, …) to the staff. A person decides; tell the customer who handles it and why, never the outcome.',
        schema: z.object({
          requestType: z.enum(REQUEST_TYPES),
          reference: z.string().nullable().describe('the record code it is about, if any'),
          summary: z.string().min(3).max(400).describe("the customer's request in their words"),
          wantsPerson: z.boolean().describe('the customer asked for a person'),
        }),
      },
    ),
    tool(
      ({ topic }) =>
        run(ctx, 'note_missing_info', async () => {
          await noteMissingInfo(ctx, topic);
          return {
            text: 'Recorded internally; do not mention this note to the customer. Say you do not have this information, and that they can ask for a person if they want help with it.',
          };
        }),
      {
        name: 'note_missing_info',
        description:
          "Note that the business's records, rules and knowledge do not cover what the customer asked, so the team can add it.",
        schema: z.object({
          topic: z
            .string()
            .min(3)
            .max(40)
            .describe(
              'the general subject in 1-3 English words, no names or personal data, e.g. "scholarships"',
            ),
        }),
      },
    ),
  ];
  const allowed = ALLOWED[ctx.route.caseType];
  return all.filter((t) => allowed.includes(t.name) && (t.name !== 'my_records' || own.length));
}

/** Runs one tool, records it for the inspector, and turns refusals into a plain answer. */
async function run(
  ctx: TurnContext,
  name: string,
  body: () => Promise<{ text: string; records?: string[] }>,
): Promise<string> {
  try {
    const { text, records = [] } = await body();
    ctx.tools.push({ name, records, ok: true });
    return text;
  } catch (error) {
    ctx.tools.push({ name, records: [], ok: false });
    if (error instanceof HttpError) return `Not available: ${error.message}`;
    logger.error('frontline.tool_failed', {
      workspace_id: ctx.workspaceId,
      tool: name,
      error: (error as Error).name,
    });
    return 'Not available right now. Tell the customer you could not check this just now.';
  }
}

function recordsOf(...records: RecordView[]) {
  return {
    text: records.length ? JSON.stringify(records) : 'No records found.',
    records: records.map((r) => `${r.type}:${r.code}`),
  };
}

/** Recall scoped to this customer's memory plus the business's general knowledge. */
async function askBrain(ctx: TurnContext, question: string) {
  const brain = await brainFor(ctx.workspaceId);
  const result = await recall(brain, {
    dataset: datasetNameFor(ctx.workspaceId),
    query: question,
    nodeName: [customerTag(ctx.customerCode), 'knowledge', 'organization'],
  });
  const text = recallText(result).slice(0, MAX_BRAIN_CHARS);
  return { text: text || 'The brain has nothing on this.' };
}

function nonEmpty(names: string[]): [string, ...string[]] {
  return names.length ? (names as [string, ...string[]]) : ['none'];
}
