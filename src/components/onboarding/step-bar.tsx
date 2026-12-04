import Link from 'next/link';
import { Check } from 'lucide-react';
import { cn } from 'cn';
import { ONBOARDING_STEPS, stepIndex, type OnboardingStepId } from '@/lib/onboarding/steps';

export function StepBar({ current }: { current: OnboardingStepId }) {
  const currentIndex = stepIndex(current);
  return (
    <nav aria-label="Onboarding progress">
      <ol className="flex w-full items-center gap-2">
        {ONBOARDING_STEPS.map((step, index) => {
          const done = index < currentIndex;
          const content = (
            <>
              <span
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium',
                  done && 'border-primary bg-primary text-primary-foreground',
                  index === currentIndex && 'border-primary',
                  index > currentIndex && 'text-muted-foreground',
                )}
              >
                {done ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn(
                  'whitespace-nowrap text-xs',
                  index === currentIndex ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {step.label}
              </span>
            </>
          );
          return (
            <li className="flex flex-1 items-center gap-2 last:flex-none" key={step.id}>
              {done ? (
                <Link
                  className="flex shrink-0 items-center gap-1.5 hover:underline"
                  href={`/onboarding/${step.id}`}
                >
                  {content}
                </Link>
              ) : (
                <span className="flex shrink-0 items-center gap-1.5">{content}</span>
              )}
              {index < ONBOARDING_STEPS.length - 1 ? (
                <span className="h-px min-w-3 flex-1 bg-border" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
