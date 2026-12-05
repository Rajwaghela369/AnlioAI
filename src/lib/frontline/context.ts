import type { RuleRow } from '@/lib/backoffice/adapter';
import type { Decision, Ledger } from '@/lib/decisions/types';
import type { BusinessPack } from '@/lib/onboarding/brief-types';
import type { Ontology } from '@/lib/ontology/schema';
import type { ChatMessage } from '@/lib/chat/store';
import type { CustomerData, RecordView, Snapshot } from './customer-data';
import type { ImageCheck } from './image-check';
import type { Route, ToolUse } from './types';

/** Everything one agent turn knows. Tools add to `ledger`, `tools`, `decision` and `requestPageId`. */
export type TurnContext = {
  workspaceId: string;
  conversationId: string;
  /** `<table>:<key>` of the persona. */
  personaKey: string;
  /** The persona's code, e.g. C-0001; the brain tags memory with it. */
  customerCode: string;
  /** Read before the turn, so the model does not spend a step on it. */
  profile: RecordView;
  /** Their records and the public ones, read before the turn so most replies need no lookup. */
  records: Snapshot;
  /** The router runs while the turn is prepared; the graph waits for it. */
  routing: Promise<Route>;
  ontology: Ontology;
  /** The business summary from onboarding. */
  businessSummary: string;
  pack: BusinessPack;
  rules: RuleRow[];
  history: ChatMessage[];
  /** Summary of the messages before `history`, in long chats. */
  summary: string | null;
  message: string;
  /** The check of an image sent with this message. */
  image: ImageCheck | null;
  data: CustomerData;
  ledger: Ledger;
  route: Route;
  tools: ToolUse[];
  decision: Decision | null;
  requestPageId: string | null;
  /** my_requests showed a decision staff made, so the reply may report it. */
  staffDecided: boolean;
};
