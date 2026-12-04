import { notFound, redirect } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StepBar } from '@/components/onboarding/step-bar';
import { ConnectBrainStep } from '@/components/onboarding/connect-brain-step';
import { ConnectNotionStep } from '@/components/onboarding/connect-notion-step';
import { SetUpBackOfficeStep } from '@/components/onboarding/set-up-back-office-step';
import { ConnectSupabaseStep } from '@/components/onboarding/connect-supabase-step';
import { DescribeBusinessStep } from '@/components/onboarding/describe-business-step';
import { DesignOntologyStep } from '@/components/onboarding/design-ontology-step';
import { ReviewStep } from '@/components/onboarding/review-step';
import { BuildStep } from '@/components/onboarding/build-step';
import { requireOnboarding } from '@/lib/onboarding/guard';
import { getBuildView } from '@/lib/onboarding/build-step';
import { getDescribeBusinessView } from '@/lib/onboarding/brief-step';
import { getDesignOntologyView } from '@/lib/onboarding/ontology-step';
import { getReviewView } from '@/lib/onboarding/review-step';
import { getConnectSupabaseView } from '@/lib/onboarding/supabase-step';
import { getConnectBrainView } from '@/lib/onboarding/brain-step';
import { getConnectNotionView } from '@/lib/onboarding/notion-step';
import { getSetUpBackOfficeView } from '@/lib/onboarding/back-office-step';
import { isStepId, ONBOARDING_STEPS, stepIndex } from '@/lib/onboarding/steps';

// Signed-in page: wait for the session check rather than prerender a shell.
export const instant = false;

const descriptions: Record<string, string> = {
  connect_supabase: 'Connect the read-only business data Anlio AI will learn from.',
  describe_business: 'Tell Anlio AI about your business, customers, and support style.',
  design_ontology: 'Shape the concepts and relationships your support agent will understand.',
  connect_brain: 'Connect the Cognee Cloud account where your business brain lives.',
  connect_notion: 'Connect the Notion workspace where your team handles requests.',
  set_up_back_office: 'Create or map the Notion databases your team works in.',
  review: 'Review the setup and approve what Anlio AI will use.',
  build: 'Build your business support brain and get ready to use it.',
};

export default async function OnboardingStepPage({
  params,
}: {
  params: Promise<{ step: string }>;
}) {
  const { step } = await params;
  if (!isStepId(step)) notFound();
  const context = await requireOnboarding();
  if (stepIndex(step) > stepIndex(context.step)) redirect(`/onboarding/${context.step}`);
  const item = ONBOARDING_STEPS.find((candidate) => candidate.id === step)!;
  if (step === 'connect_supabase') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <ConnectSupabaseStep view={await getConnectSupabaseView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'describe_business') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <DescribeBusinessStep view={await getDescribeBusinessView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'connect_brain') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <ConnectBrainStep view={await getConnectBrainView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'connect_notion') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <ConnectNotionStep view={await getConnectNotionView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'set_up_back_office') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <SetUpBackOfficeStep view={await getSetUpBackOfficeView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'design_ontology') {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <DesignOntologyStep view={await getDesignOntologyView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'review') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <ReviewStep view={await getReviewView(context.workspaceId)} />
      </div>
    );
  }
  if (step === 'build') {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
        <StepBar current={step} />
        <BuildStep view={await getBuildView(context.workspaceId)} />
      </div>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-10 px-6 py-10">
      <StepBar current={step} />
      <Card className="mx-auto w-full max-w-2xl">
        <CardHeader className="gap-2">
          <CardTitle className="text-2xl">{item.label}</CardTitle>
          <p className="text-sm text-muted-foreground">{descriptions[step]}</p>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border border-dashed p-10 text-center">
            <p className="font-medium">Coming soon</p>
            <p className="mt-2 text-sm text-muted-foreground">
              This part of your setup is being prepared.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
