// Business home: what the owner sees after going live. Client-safe.

export type HomeRule = { text: string; active: boolean; approver: string | null };

export type HomeView = {
  /** Read live from their Decision Rules; null when Notion could not be read just now. */
  rules: HomeRule[] | null;
  rulesError: string | null;
  rulesUrl: string;
  requestsUrl: string;
  /** False until the optional Priority field is added to their Requests. */
  hasPriority: boolean;
};

// POST /api/back-office/priority → { ok: true }   (adds or maps the Priority field)
