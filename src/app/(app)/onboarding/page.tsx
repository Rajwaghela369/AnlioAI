import { redirect } from 'next/navigation';
import { requireOnboarding } from '@/lib/onboarding/guard';

export const dynamic = 'force-dynamic';

export default async function OnboardingPage() {
  const { step } = await requireOnboarding();
  redirect(`/onboarding/${step}`);
}
