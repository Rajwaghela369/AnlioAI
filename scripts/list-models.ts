/**
 * Lists the Gemini models the configured key can actually call, and optionally
 * probes them.
 *
 *   npm run models            # models that advertise generateContent
 *   npm run models -- --probe # also send a one-token request to each
 *
 * ListModels advertises models the key cannot use: a model can be listed and
 * still answer 404 ("no longer available to new users") or 429 ("high demand").
 * `--probe` is the only way to know, and it is what settled GEMINI_MODEL.
 */

import 'dotenv/config';

import { getEnv } from '../src/lib/config/env';

const probe = process.argv.includes('--probe');
const all = process.argv.includes('--all');

const API = 'https://generativelanguage.googleapis.com/v1beta';

async function main() {
  const key = getEnv().GEMINI_API_KEY;

  const res = await fetch(`${API}/models?key=${key}&pageSize=200`);
  if (!res.ok) {
    console.error(`ListModels failed: ${res.status}`);
    process.exit(1);
  }

  const body = (await res.json()) as {
    models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
  };

  const names = (body.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((n) => all || !/gemma|embedding|aqa|tts|audio|dialog|learnlm|lyria|robotics/i.test(n))
    .sort();

  if (!probe) {
    console.log(names.join('\n'));
    console.log(`\n${names.length} models advertise generateContent.`);
    console.log('Listed does not mean callable — re-run with --probe.');
    return;
  }

  for (const model of names) {
    const r = await fetch(`${API}/models/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with: ready' }] }] }),
    });

    const j = (await r.json()) as { error?: { message?: string } };
    const note = r.ok ? '' : (j.error?.message ?? '').slice(0, 80);
    console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${model.padEnd(30)} ${note}`);
  }
}

void main();
