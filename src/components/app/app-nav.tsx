'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function AppNav() {
  const pathname = usePathname();

  if (!pathname.startsWith('/home') && !pathname.startsWith('/chat')) {
    return null;
  }

  return (
    <nav className="mr-auto ml-8 flex items-center gap-4 text-sm text-muted-foreground">
      <Link className="underline-offset-4 hover:underline" href="/home">
        Home
      </Link>
      <Link className="underline-offset-4 hover:underline" href="/chat">
        Customer chat
      </Link>
    </nav>
  );
}
