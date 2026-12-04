import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import { auth } from './server';

export type CurrentUser = { id: string; email: string; name: string | null };

/** The logged-in owner, or a redirect to sign-in. */
export async function requireUser(): Promise<CurrentUser> {
  // The session is per request; without this Next tries to prerender the auth call.
  await connection();
  const { data } = await auth.getSession();
  if (!data?.user) redirect('/sign-in');
  return { id: data.user.id, email: data.user.email, name: data.user.name ?? null };
}
