import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { createAgent } from 'langchain';
import { platformModel, traced } from '@/lib/agents/model';
import { withRetries } from '@/lib/agents/structured';
import { HttpError } from '@/lib/api/http';
import { addMessage, recordEvent, type ChatMessage } from '@/lib/chat/store';
import { makesPromise } from '@/lib/decisions/promise';
import type { TurnContext } from './context';
import { systemPromptFor } from './prompt';
import { startRequest } from './requests';
import { briefInBackground } from '@/lib/backoffice/case-brief';
import { summarizeInBackground } from './summary';
import { textsFor } from './templates';
import { isUnclear } from './image-check';
import { toolsFor } from './tools';
import type { TurnInspection } from './types';

export type TurnEvents = {
  onText: (text: string) => void;
  /** The promise check replaced the streamed reply. */
  onReplace: (text: string) => void;
};

export type TurnResult = { message: ChatMessage; inspection: TurnInspection };

const TurnState = Annotation.Root({
  reply: Annotation<string>,
  rewritten: Annotation<boolean>,
  result: Annotation<TurnResult | null>,
});
type State = typeof TurnState.State;

/** One customer turn: route → (hand over | respond with tools) → promise check → save. */
export async function runTurn(ctx: TurnContext, events: TurnEvents): Promise<TurnResult> {
  const graph = new StateGraph(TurnState)
    .addNode('route', async () => {
      ctx.route = await ctx.routing;
      // A check we cannot trust goes to a person instead of the model guessing.
      if (ctx.image && isUnclear(ctx.image)) {
        ctx.route = { ...ctx.route, caseType: 'hand_over', reason: 'The image check was unclear.' };
      }
      return {};
    })
    .addNode('hand_over', () => handOver(ctx, events))
    .addNode('respond', () => respond(ctx, events))
    .addNode('check', (state: State) => check(ctx, state, events))
    .addNode('save', (state: State) => save(ctx, state))
    .addEdge(START, 'route')
    .addConditionalEdges('route', () =>
      ctx.route.wantsPerson || ctx.route.caseType === 'hand_over' ? 'hand_over' : 'respond',
    )
    .addEdge('hand_over', 'save')
    .addEdge('respond', 'check')
    .addEdge('check', 'save')
    .addEdge('save', END)
    .compile();

  const final = await graph
    .invoke({ reply: '', rewritten: false, result: null })
    .finally(() => ctx.data.close());
  if (!final.result) throw new HttpError(500, 'The reply was not saved.');
  return final.result;
}

/** No model needed: the decision path starts the hand-over and the reply says who takes over. */
async function handOver(ctx: TurnContext, events: TurnEvents) {
  const started = await startRequest(ctx, {
    requestType: ctx.route.requestType ?? 'Other',
    reference: ctx.route.reference,
    summary: ctx.message,
    wantsPerson: true,
  });
  const texts = textsFor(ctx.route.language);
  const who = started.handledBy === 'our team' ? texts.ourTeam : texts.our(started.handledBy);
  const reply = ctx.image && isUnclear(ctx.image) ? texts.unclearImage(who) : texts.handOver(who);
  events.onText(reply);
  return { reply };
}

async function respond(ctx: TurnContext, events: TurnEvents) {
  const today = new Date().toISOString().slice(0, 10);
  const history = ctx.history.map((m) => ({
    role: m.role === 'customer' ? ('user' as const) : ('assistant' as const),
    content: m.text,
  }));

  const reply = await withRetries(
    'frontline',
    ctx.workspaceId,
    { chars: ctx.message.length, turns: ctx.history.length },
    async (signal) => {
      let streamed = false;
      const agent = createAgent({
        model: platformModel({ effort: 'low' }),
        tools: toolsFor(ctx),
        systemPrompt: systemPromptFor(ctx, today),
      });
      let messages: BaseMessage[] = [];
      try {
        const stream = await agent.stream(
          { messages: [...history, { role: 'user', content: ctx.message }] },
          {
            ...traced('frontline', ctx.workspaceId),
            recursionLimit: 16,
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
        if (streamed) {
          throw new HttpError(502, 'The reply was cut off. Please send your message again.');
        }
        throw error;
      }
      const last = messages.at(-1);
      const text = last && AIMessage.isInstance(last) ? last.text.trim() : '';
      return { value: text || textsFor(ctx.route.language).safeReply, messages };
    },
  );
  return { reply };
}

/** Staff decide outcomes, so a reply that promises one is rewritten once, else replaced. */
async function check(ctx: TurnContext, state: State, events: TurnEvents) {
  // Reporting what staff already decided is not a promise.
  if (ctx.staffDecided || !makesPromise(state.reply)) return {};
  const texts = textsFor(ctx.route.language);
  let reply = ctx.requestPageId ? texts.safeReplyStarted : texts.safeReply;
  try {
    const rewrite = await platformModel({ effort: 'low' }).invoke(
      [
        {
          role: 'system',
          content:
            'Rewrite this support reply so it promises no outcome (nothing approved, refunded, cancelled or guaranteed). Keep the facts and the tone. Say that the team decides. Reply with the new text only.',
        },
        { role: 'user', content: state.reply },
      ],
      traced('frontline-rewrite', ctx.workspaceId),
    );
    const text = rewrite.text.trim();
    if (text && !makesPromise(text)) reply = text;
  } catch {
    // The safe reply is used instead.
  }
  events.onReplace(reply);
  return { reply, rewritten: true };
}

async function save(ctx: TurnContext, state: State) {
  const message = await addMessage(ctx.conversationId, 'agent', state.reply);
  const inspection: TurnInspection = {
    route: ctx.route,
    tools: ctx.tools,
    decision: ctx.decision,
    requestPageId: ctx.requestPageId,
    rewritten: Boolean(state.rewritten),
    image: ctx.image,
  };
  const eventId = await recordEvent(ctx.conversationId, {
    route: ctx.route,
    tools: ctx.tools,
    decision: ctx.decision ?? undefined,
    requestPageId: ctx.requestPageId ?? undefined,
    facts: ctx.requestPageId ? ctx.ledger : undefined,
    messageId: BigInt(message.id),
  });
  if (ctx.requestPageId) briefInBackground(ctx.workspaceId, eventId);
  summarizeInBackground(ctx.workspaceId, ctx.conversationId);
  return { result: { message, inspection } };
}
