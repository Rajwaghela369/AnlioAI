// Phrases that promise an outcome only staff can give. Used on decision reasons and agent replies.
const PROMISES = [
  /\b(is|has been|was|been) (approved|accepted|granted|refunded|replaced|cancell?ed|processed)\b(?! by)/i,
  /\b(we|I)('ll| will| have| already)? (refund|replace|reimburse|approve|cancel|pay|credit)\b/i,
  /\byou('ll| will) (get|receive) (a |your )?(refund|money|replacement|credit)\b/i,
  /\bguarantee[ds]?\b/i,
];

/** "I can't confirm that your refund is approved" says the opposite of a promise. */
const NEGATION = /\b(not|cannot|unable|never)\b|n['’]t\b/i;

export function makesPromise(text: string): boolean {
  return text
    .split(/(?<=[.!?;])\s+|,?\s+but\s+/i)
    .some((sentence) => !NEGATION.test(sentence) && PROMISES.some((p) => p.test(sentence)));
}
