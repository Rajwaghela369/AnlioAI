import Image from 'next/image';
import { cn } from 'cn';

/** The Anlio AI mark with its name. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2 font-semibold tracking-tight', className)}>
      <Image alt="" className="size-7 rounded-md" height={28} priority src="/logo.png" width={28} />
      Anlio AI
    </span>
  );
}
