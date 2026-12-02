import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, secretAad } from './secrets';

// Enough env for getEnv() to validate inside this module's tests.
beforeAll(() => {
  process.env.SESSION_MASTER_KEY = randomBytes(32).toString('base64');
  process.env.DATABASE_URL ??= 'postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/db';
  process.env.COGNEE_BASE_URL ??= 'https://tenant-abc123.aws.cognee.ai';
  process.env.COGNEE_API_KEY ??= 'cognee-test-key';
  process.env.COGNEE_TENANT_ID ??= 'tenant-abc123';
  process.env.GEMINI_API_KEY ??= 'test-key';
  process.env.LANGFUSE_PUBLIC_KEY ??= 'pk-test';
  process.env.LANGFUSE_SECRET_KEY ??= 'sk-test';
});

describe('session credential encryption', () => {
  const aad = secretAad('8f1c2b3a-0000-4000-8000-000000000000', 'supabase_db_url');

  it('round-trips a credential', () => {
    const secret = 'AIzaSyExample0000000000000000000000000';
    expect(decryptSecret(encryptSecret(secret, aad), aad)).toBe(secret);
  });

  it('produces a different ciphertext each time', () => {
    const a = encryptSecret('same', aad);
    const b = encryptSecret('same', aad);
    expect(a.equals(b)).toBe(false);
  });

  it('refuses a ciphertext bound to another session or field', () => {
    const stored = encryptSecret('secret', aad);
    const otherField = secretAad('8f1c2b3a-0000-4000-8000-000000000000', 'notion_token');
    const otherWorkspace = secretAad('00000000-0000-4000-8000-000000000000', 'supabase_db_url');

    expect(() => decryptSecret(stored, otherField)).toThrow();
    expect(() => decryptSecret(stored, otherWorkspace)).toThrow();
  });

  it('refuses tampered ciphertext', () => {
    const stored = encryptSecret('secret', aad);
    stored[stored.length - 1] ^= 0xff;
    expect(() => decryptSecret(stored, aad)).toThrow();
  });

  it('refuses a truncated buffer', () => {
    expect(() => decryptSecret(Buffer.from([1, 2, 3]), aad)).toThrow(/too short/);
  });
});
