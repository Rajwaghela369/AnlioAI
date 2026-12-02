import { redirect } from 'next/navigation';
import { requireOnboarding } from '@/lib/onboarding/guard';

// Signed-in page: wait for the session check rather than prerender a shell.
export const instant = false;

export default async function OnboardingPage() {
  const { step } = await requireOnboarding();
  redirect(`/onboarding/${step}`);
}
