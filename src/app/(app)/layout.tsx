import { Suspense } from 'react';
import { Logo } from '@/components/app/logo';
import { AppNav } from '@/components/app/app-nav';
import { UserMenu } from '@/components/app/user-menu';
import { Skeleton } from '@/components/ui/skeleton';

export default function AppLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex h-16 items-center justify-between border-b px-6">
        <Logo />
        <AppNav />
        <UserMenu />
      </header>
      <main className="flex flex-1 flex-col">
        {/* Pages here read the session, so they render on request (cacheComponents). */}
        <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
      </main>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="mx-auto h-64 w-full max-w-2xl" />
    </div>
  );
}
