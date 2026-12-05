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
import { routeMessage } from './router';
import { checkImage, cleanImage, imageFacts, type ImageCheck } from './image-check';
import type { Ontology } from '@/lib/ontology/schema';
import { RECENT_MESSAGES } from './summary';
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
  try {
    await readCustomerData(() => data.profile());
  } finally {
    await data.close();
  }
  // Warms the rules cache so the first message does not wait on Notion.
  rulesAndStaffFor(workspaceId).catch((error: Error) =>
    logger.warn('frontline.rules_warm_failed', { workspace_id: workspaceId, error: error.name }),
  );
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
  image: Buffer | null = null,
): Promise<(events: TurnEvents) => Promise<TurnResult>> {
  if (!text && !image) throw new HttpError(400, 'Type a message first.');
  const conversation = await getConversation(workspaceId, conversationId);
  const [ontology, brief, dbUrl, history] = await Promise.all([
    latestOntology(workspaceId),
    getBriefDraft(workspaceId),
    readOnlyUrlFor(workspaceId),
    listMessages(conversationId).then((all) => all.slice(-RECENT_MESSAGES)),
  ]);
  if (!brief) throw new HttpError(409, 'Describe your business first.');
  const routing = routeMessage(workspaceId, history, text || '(the customer sent an image)');
  // Awaited in the graph; this only stops an early failure from going unhandled.
  routing.catch(() => undefined);

  const ledger = {};
  const data = new CustomerData(
    ontology,
    dbUrl,
    customerKeyOf(ontology, conversation.customerKey),
    ledger,
  );
  let rules: TurnContext['rules'];
  let profile: TurnContext['profile'];
  let records: TurnContext['records'];
  let checked: ImageCheck | null;
  try {
    [{ rules }, [profile, records], checked] = await Promise.all([
      withNotion('frontline.rules_failed', workspaceId, () => rulesAndStaffFor(workspaceId)),
      readCustomerData(async () => [await data.profile(), await data.snapshot()] as const),
      image ? checkUpload(workspaceId, image, text, brief.summary, ontology) : null,
    ]);
  } catch (error) {
    await data.close();
    throw error;
  }
  if (checked) Object.assign(ledger, imageFacts(checked));
  await addMessage(conversationId, 'customer', text, Boolean(image));

  const ctx: TurnContext = {
    workspaceId,
    conversationId,
    personaKey: conversation.customerKey,
    customerCode: profile.code,
    profile,
    records,
    routing,
    ontology,
    businessSummary: brief.summary,
    summary: conversation.summary,
    pack: brief.pack,
    rules,
    history,
    message: text || '(the customer sent an image)',
    image: checked,
    data,
    ledger,
    route: {
      caseType: 'inform',
      needsDecision: false,
      requestType: null,
      reference: null,
      wantsPerson: false,
      language: 'en',
      reason: '',
    },
    tools: [],
    decision: null,
    requestPageId: null,
    staffDecided: false,
  };
  return (events) => runTurn(ctx, events);
}

/** Strips the image's metadata and checks it; the bytes are dropped after this. */
async function checkUpload(
  workspaceId: string,
  image: Buffer,
  text: string,
  businessSummary: string,
  ontology: Ontology,
) {
  const documents = ontology.types.find((t) => t.role === 'Document');
  return checkImage(workspaceId, await cleanImage(image), {
    business: businessSummary.slice(0, 600),
    message: text,
    documents: documents ? `${documents.name}: ${documents.description}` : null,
  });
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
