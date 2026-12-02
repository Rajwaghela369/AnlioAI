import { redirect } from 'next/navigation';
import { auth } from './server';

export type CurrentUser = { id: string; email: string; name: string | null };

/** The logged-in owner, or a redirect to sign-in. */
export async function requireUser(): Promise<CurrentUser> {
  const { data } = await auth.getSession();
  if (!data?.user) redirect('/sign-in');
  return { id: data.user.id, email: data.user.email, name: data.user.name ?? null };
}
