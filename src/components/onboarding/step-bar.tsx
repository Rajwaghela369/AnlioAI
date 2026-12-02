import Link from 'next/link';
import { Check } from 'lucide-react';
import { cn } from 'cn';
import { ONBOARDING_STEPS, stepIndex, type OnboardingStepId } from '@/lib/onboarding/steps';

export function StepBar({ current }: { current: OnboardingStepId }) {
  const currentIndex = stepIndex(current);
  return (
    <nav aria-label="Onboarding progress" className="overflow-x-auto">
      <ol className="flex min-w-max items-center gap-2 sm:gap-4">
        {ONBOARDING_STEPS.map((step, index) => {
          const done = index < currentIndex;
          const content = (
            <>
              <span
                className={cn(
                  'flex size-7 items-center justify-center rounded-full border text-xs font-medium',
                  done && 'border-primary bg-primary text-primary-foreground',
                  index === currentIndex && 'border-primary',
                  index > currentIndex && 'text-muted-foreground',
                )}
              >
                {done ? <Check className="size-3.5" /> : index + 1}
              </span>
              <span
                className={cn(
                  'text-xs',
                  index === currentIndex ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {step.label}
              </span>
            </>
          );
          return (
            <li className="flex items-center gap-2" key={step.id}>
              {done ? (
                <Link
                  className="flex items-center gap-2 hover:underline"
                  href={`/onboarding/${step.id}`}
                >
                  {content}
                </Link>
              ) : (
                <span className="flex items-center gap-2">{content}</span>
              )}
              {index < ONBOARDING_STEPS.length - 1 ? (
                <span className="mx-1 h-px w-4 bg-border sm:w-8" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
