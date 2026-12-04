import Image from 'next/image';
import Link from 'next/link';

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
      <Image
        alt=""
        className="size-16 rounded-2xl"
        height={64}
        priority
        src="/logo.png"
        width={64}
      />
      <div className="space-y-3">
        <h1 className="text-4xl font-semibold tracking-tight">Anlio AI</h1>
        <p className="text-muted-foreground">An AI support agent built from your own data</p>
      </div>
      <div className="flex flex-col items-center gap-3">
        <Link
          className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80"
          href="/sign-up"
        >
          Set up your business
        </Link>
        <Link
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
          href="/sign-in"
        >
          Sign in
        </Link>
      </div>
    </main>
  );
}
