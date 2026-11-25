import { describe, expect, it } from 'vitest';
import { logger } from './logger';

/**
 * Phase 1 requires server logs without message text, keys or tokens. These
 * tests pin that rule so a later change cannot quietly loosen it.
 */

describe('log scrubbing', () => {
  it('redacts credential-shaped field names', () => {
    const out = logger.scrub({
      gemini_key: 'AIzaSyExample0000000000000000000000000',
      notion_token: 'ntn_abcdefghijklmnopqrstuvwxyz012345',
      password: 'hunter2',
      authorization: 'Bearer abc',
    });

    expect(Object.values(out)).toEqual(['[redacted]', '[redacted]', '[redacted]', '[redacted]']);
  });

  it('redacts conversation content by field name', () => {
    const out = logger.scrub({ message: 'Where is my order?', content: 'a reply' });
    expect(out).toEqual({ message: '[redacted]', content: '[redacted]' });
  });

  it('redacts credential-shaped values under innocent field names', () => {
    const out = logger.scrub({
      note: 'AIzaSyExample0000000000000000000000000',
      dsn: 'postgresql://user:pw@host/db',
    });

    expect(out).toEqual({ note: '[redacted]', dsn: '[redacted]' });
  });

  it('replaces long free text with its length only', () => {
    const out = logger.scrub({ detail: 'x'.repeat(500) });
    expect(out.detail).toBe('[text:500chars]');
  });

  it('keeps safe operational fields', () => {
    const out = logger.scrub({
      session_id: '8f1c2b3a-0000-4000-8000-000000000000',
      step: 'cognee',
      attempts: 2,
      ok: true,
    });

    expect(out).toEqual({
      session_id: '8f1c2b3a-0000-4000-8000-000000000000',
      step: 'cognee',
      attempts: 2,
      ok: true,
    });
  });

  it('scrubs nested objects', () => {
    const out = logger.scrub({ resource: { kind: 'upload', token: 'abc' } });
    expect(out.resource).toEqual({ kind: 'upload', token: '[redacted]' });
  });
});
