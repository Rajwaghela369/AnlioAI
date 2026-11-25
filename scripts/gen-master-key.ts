/**
 * Writes a fresh SESSION_MASTER_KEY straight into an env file, so the value is
 * never copied through a terminal or clipboard where padding can be lost.
 *
 *   npm run gen:key           # writes .env
 *   npm run gen:key -- .env.local
 *
 * Refuses to overwrite an existing valid key unless --force is passed:
 * replacing the key makes every credential already in the database
 * undecryptable.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const force = args.includes('--force');
const file = args.find((a) => !a.startsWith('--')) ?? '.env';

if (!existsSync(file)) {
  console.error(`${file} does not exist. Copy it from .env.example first.`);
  process.exit(1);
}

const KEY = 'SESSION_MASTER_KEY';
const contents = readFileSync(file, 'utf8');
const lines = contents.split(/\r?\n/);
const index = lines.findIndex((l) => l.trimStart().startsWith(`${KEY}=`));

if (index !== -1) {
  const current = lines[index].slice(lines[index].indexOf('=') + 1).trim();
  const bytes = Buffer.from(current.replace(/^["']|["']$/g, ''), 'base64').length;

  if (bytes === 32 && !force) {
    console.log(`${file} already holds a valid 32-byte ${KEY}. Pass --force to replace it.`);
    console.log('Replacing it makes every credential already encrypted with it unreadable.');
    process.exit(0);
  }

  if (current.length > 0) {
    console.log(`Replacing the existing ${KEY} (${bytes} bytes decoded — ${32} expected).`);
  }
}

const key = randomBytes(32).toString('base64');
const line = `${KEY}=${key}`;

if (index === -1) lines.push(line);
else lines[index] = line;

writeFileSync(file, lines.join('\n'), { mode: 0o600 });
console.log(`Wrote a new 32-byte ${KEY} to ${file}. The value was not printed.`);
