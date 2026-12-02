import { requireActiveWorkspace } from '@/lib/onboarding/guard';

// Signed-in page: wait for the session check rather than prerender a shell.
export const instant = false;

export default async function HomePage() {
  await requireActiveWorkspace();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center px-6 py-12">
      <h1 className="text-2xl font-semibold">Your business home</h1>
    </div>
  );
}
