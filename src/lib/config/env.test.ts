import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkEuRegions, type Env } from './env';

function env(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
    ENFORCE_EU_REGIONS: true,
    DATABASE_URL: 'postgresql://u:p@ep-x.eu-central-1.aws.neon.tech/db',
    APP_URL: 'http://localhost:3000',
    SESSION_MASTER_KEY: randomBytes(32).toString('base64'),
    NOTION_TOKEN: undefined,
    COGNEE_BASE_URL: 'https://tenant-abc123.aws.cognee.ai',
    COGNEE_API_KEY: 'cognee-test-key',
    COGNEE_TENANT_ID: 'tenant-abc123',
    COGNEE_REGION: 'eu',
    OPENAI_API_KEY: 'test-key',
    OPENAI_MODEL: 'gpt-5.4-mini',
    GEMINI_API_KEY: 'test-key',
    GEMINI_MODEL: 'gemini-3-flash-preview',
    GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
    LANGFUSE_BASE_URL: 'https://cloud.langfuse.com',
    LANGFUSE_PUBLIC_KEY: 'pk-test',
    LANGFUSE_SECRET_KEY: 'sk-test',
    ...overrides,
  };
}

describe('EU region check', () => {
  it('accepts an EU Neon host, EU Langfuse and an EU Cognee workspace', () => {
    expect(checkEuRegions(env())).toEqual([]);
  });

  it('flags a non-EU Neon region', () => {
    const findings = checkEuRegions(
      env({ DATABASE_URL: 'postgresql://u:p@ep-x.us-east-2.aws.neon.tech/db' }),
    );
    expect(findings.map((f) => f.service)).toEqual(['Neon']);
  });

  it('flags the US Langfuse host', () => {
    const findings = checkEuRegions(env({ LANGFUSE_BASE_URL: 'https://us.cloud.langfuse.com' }));
    expect(findings.map((f) => f.service)).toEqual(['Langfuse']);
  });

  it('flags a non-EU Cognee workspace region', () => {
    const findings = checkEuRegions(env({ COGNEE_REGION: 'us-east-1' }));
    expect(findings.map((f) => f.service)).toEqual(['Cognee']);
  });

  it('flags several services at once', () => {
    const findings = checkEuRegions(
      env({
        DATABASE_URL: 'postgresql://u:p@ep-x.us-east-2.aws.neon.tech/db',
        LANGFUSE_BASE_URL: 'https://us.cloud.langfuse.com',
      }),
    );
    expect(findings.map((f) => f.service)).toEqual(['Neon', 'Langfuse']);
  });
});
