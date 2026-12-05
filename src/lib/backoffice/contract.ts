// The back-office contract: what every business's Notion must offer. Client-safe (no server imports).

export const STATUSES = ['New', 'In progress', 'Waiting', 'Approved', 'Rejected', 'Done'] as const;
export type Status = (typeof STATUSES)[number];

export const REQUEST_TYPES = [
  'Refund',
  'Approval',
  'Complaint',
  'Question',
  'Appointment',
  'Other',
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

export const PRIORITIES = ['Urgent', 'Normal'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** What a field holds, independent of the Notion property type used for it. */
export type FieldKind =
  | 'title'
  | 'text'
  | 'choice'
  | 'choices'
  | 'status'
  | 'number'
  | 'email'
  | 'url'
  | 'date'
  | 'checkbox';

export type ContractField = {
  label: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly string[];
};

/** Notion property types each kind can be written to, best first (the first one is used when we create it). */
export const COMPATIBLE: Record<FieldKind, string[]> = {
  title: ['title'],
  text: ['rich_text', 'select'],
  choice: ['select', 'status', 'rich_text'],
  choices: ['multi_select', 'rich_text'],
  status: ['select', 'status'],
  number: ['number'],
  email: ['email', 'rich_text'],
  url: ['url', 'rich_text'],
  date: ['date'],
  checkbox: ['checkbox'],
};

export const CONTRACT = {
  requests: {
    title: 'Requests',
    purpose: 'Things the AI hands to your team: refunds, approvals, complaints.',
    fields: {
      title: { label: 'Request', kind: 'title', required: true },
      type: { label: 'Type', kind: 'choice', options: REQUEST_TYPES },
      status: { label: 'Status', kind: 'status', required: true, options: STATUSES },
      customer: { label: 'Customer', kind: 'text' },
      subject: { label: 'Subject', kind: 'text' },
      amount: { label: 'Amount', kind: 'number' },
      priority: { label: 'Priority', kind: 'choice', options: PRIORITIES },
      owner: { label: 'Owner', kind: 'text' },
      outcomeNote: { label: 'Outcome note', kind: 'text' },
      traceLink: { label: 'Trace', kind: 'url' },
    },
  },
  decisions: {
    title: 'Decisions',
    purpose: 'What your team decided on each request, and why.',
    fields: {
      case: { label: 'Case', kind: 'title', required: true },
      caseType: { label: 'Case type', kind: 'choice', options: REQUEST_TYPES },
      outcome: { label: 'Outcome', kind: 'choice', options: ['Approved', 'Rejected', 'Escalated'] },
      rule: { label: 'Rule', kind: 'text' },
      policyVersion: { label: 'Policy version', kind: 'text' },
      decidedBy: { label: 'Decided by', kind: 'text' },
      rationale: { label: 'Rationale', kind: 'text' },
      date: { label: 'Date', kind: 'date' },
    },
  },
  staff: {
    title: 'Staff & Roles',
    purpose: 'Who handles which requests, and who stands in for them.',
    fields: {
      name: { label: 'Name', kind: 'title', required: true },
      email: { label: 'Email', kind: 'email' },
      role: { label: 'Role', kind: 'text' },
      handles: { label: 'Handles', kind: 'choices', options: REQUEST_TYPES },
      backup: { label: 'Backup', kind: 'text' },
    },
  },
  rules: {
    title: 'Decision Rules',
    purpose: 'Your business rules, which decide when a person must approve.',
    fields: {
      rule: { label: 'Rule', kind: 'title', required: true },
      condition: { label: 'Condition', kind: 'text' },
      action: { label: 'Action', kind: 'text' },
      approver: { label: 'Approver', kind: 'text' },
      active: { label: 'Active', kind: 'checkbox' },
    },
  },
} as const satisfies Record<
  string,
  { title: string; purpose: string; fields: Record<string, ContractField> }
>;

export type ContractKey = keyof typeof CONTRACT;
export const CONTRACT_KEYS = Object.keys(CONTRACT) as ContractKey[];

export function contractFields(key: ContractKey): [string, ContractField][] {
  return Object.entries(CONTRACT[key].fields) as [string, ContractField][];
}
