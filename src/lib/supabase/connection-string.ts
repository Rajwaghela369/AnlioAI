import { HttpError } from '@/lib/api/http';

export const READONLY_ROLE = 'anlio_readonly';

export type ParsedConnection = {
  url: string;
  projectRef: string;
  host: string;
  region: string;
};

const POOLER_HOST = /^aws-\d+-([a-z]+-[a-z]+-\d)\.pooler\.supabase\.com$/;
const DIRECT_HOST = /^db\.[a-z0-9]+\.supabase\.co$/;
const PROJECT_REF = /^[a-z0-9]{20}$/;

/** Checks a pasted Supabase pooler URI: our read-only user, an EU region. */
export function parseConnectionString(raw: string): ParsedConnection {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HttpError(400, 'That is not a connection string. It starts with postgresql://');
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new HttpError(400, 'The connection string must start with postgresql://');
  }

  const host = url.hostname.toLowerCase();
  if (DIRECT_HOST.test(host)) {
    throw new HttpError(
      400,
      'This is the direct connection string. In Supabase → Connect, set Method to "Session pooler" and copy that one.',
    );
  }
  const region = POOLER_HOST.exec(host)?.[1];
  if (!region) {
    throw new HttpError(
      400,
      'This does not look like a Supabase pooler address (….pooler.supabase.com).',
    );
  }
  if (!region.startsWith('eu-')) {
    throw new HttpError(
      422,
      `This project runs in ${region}. Anlio AI only connects to projects in an EU region.`,
    );
  }

  const user = decodeURIComponent(url.username);
  const [role, projectRef = ''] = user.split('.');
  if (role !== READONLY_ROLE) {
    throw new HttpError(
      400,
      `Use the read-only user, not "${role || 'empty'}". The user is ${READONLY_ROLE}.<your-project-ref>.`,
    );
  }
  if (!PROJECT_REF.test(projectRef)) {
    throw new HttpError(
      400,
      `Add your project ref to the user: ${READONLY_ROLE}.<your-project-ref>.`,
    );
  }

  const password = decodeURIComponent(url.password);
  if (!password || password.includes('YOUR-PASSWORD')) {
    throw new HttpError(400, 'Put the password from the script into the connection string.');
  }

  // pg reads sslmode as "verify the certificate"; the client sets its own TLS options.
  url.searchParams.delete('sslmode');
  return { url: url.toString(), projectRef, host, region };
}
