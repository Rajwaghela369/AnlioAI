import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { getEnv } from '@/lib/config/env';

/**
 * Credential encryption for the session store.
 *
 * Gemini keys, Notion tokens and Supabase keys are encrypted here, in the
 * server, with AES-256-GCM. The master key lives only in the server's
 * environment, so a copy of the database on its own reveals no credentials.
 *
 * Stored layout (single buffer, written to a `bytea` column):
 *   [ version: 1 ][ iv: 12 ][ auth tag: 16 ][ ciphertext: n ]
 *
 * `aad` binds a ciphertext to its context — pass the session ID and the field
 * name, so a row's encrypted Gemini key cannot be moved to another row or
 * another column and still decrypt.
 */

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function masterKey(): Buffer {
  return Buffer.from(getEnv().SESSION_MASTER_KEY, 'base64');
}

export function encryptSecret(plaintext: string, aad: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptSecret(stored: Buffer, aad: string): string {
  if (stored.length < 1 + IV_BYTES + TAG_BYTES) {
    throw new Error('Ciphertext is too short to be valid');
  }
  if (stored[0] !== VERSION) {
    throw new Error(`Unsupported ciphertext version ${stored[0]}`);
  }

  const iv = stored.subarray(1, 1 + IV_BYTES);
  const tag = stored.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const ciphertext = stored.subarray(1 + IV_BYTES + TAG_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', masterKey(), iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/** Context string for a credential field, used as the AAD. */
export function secretAad(workspaceId: string, field: string): string {
  return `workspace:${workspaceId}:${field}`;
}
