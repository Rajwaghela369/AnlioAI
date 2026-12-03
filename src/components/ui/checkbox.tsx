import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from 'cn';

function Checkbox({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <span className="relative inline-flex size-4 shrink-0">
      <input
        type="checkbox"
        data-slot="checkbox"
        className={cn(
          'peer size-4 cursor-pointer appearance-none rounded border border-input bg-background outline-none checked:border-primary checked:bg-primary focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50',
          className,
        )}
        {...props}
      />
      <Check className="pointer-events-none absolute inset-0 hidden size-4 p-0.5 text-primary-foreground peer-checked:block" />
    </span>
  );
}

export { Checkbox };
