import { createNeonAuth } from '@neondatabase/auth/next/server';
import { getEnv } from '@/lib/config/env';

function createAuth() {
  const { NEON_AUTH_BASE_URL, NEON_AUTH_COOKIE_SECRET } = getEnv();
  if (!NEON_AUTH_BASE_URL || !NEON_AUTH_COOKIE_SECRET) {
    throw new Error(
      'Neon Auth is not configured: set NEON_AUTH_BASE_URL and NEON_AUTH_COOKIE_SECRET',
    );
  }
  return createNeonAuth({
    baseUrl: NEON_AUTH_BASE_URL,
    cookies: { secret: NEON_AUTH_COOKIE_SECRET },
  });
}

export const auth = createAuth();
