import { HttpError } from '@/lib/api/http';
import { addMessage, getConversation, listMessages, startConversation } from '@/lib/chat/store';
import { rulesAndStaffFor } from '@/lib/decisions/rules';
import { latestOntology } from '@/lib/engine/sync';
import { logger } from '@/lib/logging/logger';
import { withNotion } from '@/lib/notion/errors';
import { getBriefDraft } from '@/lib/onboarding/brief-step';
import { readOnlyUrlFor } from '@/lib/supabase/client';
import type { TurnContext } from './context';
import { CustomerData, customerKeyOf, listPersonas } from './customer-data';
import { runTurn, type TurnEvents, type TurnResult } from './graph';
import type { Persona } from './types';

export async function getPersonas(workspaceId: string): Promise<Persona[]> {
  const ontology = await latestOntology(workspaceId);
  return readCustomerData(() =>
    readOnlyUrlFor(workspaceId).then((url) => listPersonas(ontology, url)),
  );
}

export async function startChat(workspaceId: string, personaKey: string) {
  const ontology = await latestOntology(workspaceId);
  const data = new CustomerData(
    ontology,
    await readOnlyUrlFor(workspaceId),
    customerKeyOf(ontology, personaKey),
    {},
  );
  await readCustomerData(() => data.profile());
  return { conversationId: await startConversation(workspaceId, personaKey) };
}

export async function getMessages(workspaceId: string, conversationId: string, afterId?: string) {
  await getConversation(workspaceId, conversationId);
  if (afterId !== undefined && !/^\d+$/.test(afterId)) throw new HttpError(400, 'Bad message id.');
  return listMessages(conversationId, afterId);
}

/**
 * Checks everything that can fail up front (so the route can still answer with { error }),
 * saves the customer's message, and returns the turn to run while the reply streams.
 */
export async function sendMessage(
  workspaceId: string,
  conversationId: string,
  text: string,
): Promise<(events: TurnEvents) => Promise<TurnResult>> {
  const conversation = await getConversation(workspaceId, conversationId);
  const [ontology, brief, dbUrl, history] = await Promise.all([
    latestOntology(workspaceId),
    getBriefDraft(workspaceId),
    readOnlyUrlFor(workspaceId),
    listMessages(conversationId),
  ]);
  if (!brief) throw new HttpError(409, 'Describe your business first.');
  const { rules } = await withNotion('frontline.rules_failed', workspaceId, () =>
    rulesAndStaffFor(workspaceId),
  );

  const ledger = {};
  const data = new CustomerData(
    ontology,
    dbUrl,
    customerKeyOf(ontology, conversation.customerKey),
    ledger,
  );
  const profile = await readCustomerData(() => data.profile());
  await addMessage(conversationId, 'customer', text);

  const ctx: TurnContext = {
    workspaceId,
    conversationId,
    personaKey: conversation.customerKey,
    customerCode: profile.code,
    ontology,
    summary: brief.summary,
    pack: brief.pack,
    rules,
    history,
    message: text,
    data,
    ledger,
    route: {
      caseType: 'inform',
      needsDecision: false,
      requestType: null,
      reference: null,
      wantsPerson: false,
      reason: '',
    },
    tools: [],
    decision: null,
    requestPageId: null,
  };
  return (events) => runTurn(ctx, events);
}

/** Supabase errors become a plain 502; codes only are logged. */
async function readCustomerData<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    logger.error('frontline.data_failed', {
      error: (error as Error).name,
      code: (error as { code?: string }).code,
    });
    throw new HttpError(502, 'Your database could not be read just now. Please try again.');
  }
}
