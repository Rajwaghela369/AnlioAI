import type { RuleRow } from '@/lib/backoffice/adapter';
import type { Decision, Ledger } from '@/lib/decisions/types';
import type { BusinessPack } from '@/lib/onboarding/brief-types';
import type { Ontology } from '@/lib/ontology/schema';
import type { ChatMessage } from '@/lib/chat/store';
import type { CustomerData, RecordView } from './customer-data';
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
  ontology: Ontology;
  summary: string;
  pack: BusinessPack;
  rules: RuleRow[];
  history: ChatMessage[];
  message: string;
  data: CustomerData;
  ledger: Ledger;
  route: Route;
  tools: ToolUse[];
  decision: Decision | null;
  requestPageId: string | null;
};
