/** Onboarding steps in order. Shared by the backend and the screens. */
export const ONBOARDING_STEPS = [
  { id: 'connect_supabase', label: 'Connect Supabase' },
  { id: 'describe_business', label: 'Describe your business' },
  { id: 'design_ontology', label: 'Design the ontology' },
  { id: 'connect_brain', label: 'Connect your brain' },
  { id: 'preview_brain', label: 'Preview the brain' },
  { id: 'connect_notion', label: 'Connect Notion' },
  { id: 'set_up_back_office', label: 'Set up back office' },
  { id: 'review', label: 'Review and approve' },
  { id: 'build', label: 'Build' },
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number]['id'];

export function isStepId(value: string): value is OnboardingStepId {
  return ONBOARDING_STEPS.some((s) => s.id === value);
}

export function stepIndex(id: OnboardingStepId): number {
  return ONBOARDING_STEPS.findIndex((s) => s.id === id);
}
