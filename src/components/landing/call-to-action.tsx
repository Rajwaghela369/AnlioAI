import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

export function CallToAction() {
  return (
    <section className="px-5 py-20 sm:px-8 sm:py-28">
      <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl border border-[#33D8FB]/25 bg-[#151D40] px-6 py-14 text-center sm:px-12">
        <div className="lp-grid absolute inset-0" />
        <div className="lp-glow absolute left-1/2 top-0 size-80 -translate-x-1/2 rounded-full bg-[#33D8FB]/15 blur-3xl" />
        <div className="relative">
          <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Try the MVP on your own data
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-slate-400">
            You need a Supabase database, a Notion page and a Cognee Cloud account.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              className="inline-flex items-center gap-2 rounded-full bg-[#33D8FB] px-5 py-3 text-sm font-semibold text-[#0F1633] transition hover:bg-[#7be7ff]"
              href="/sign-up"
            >
              Try the MVP
              <ArrowRight className="size-4" />
            </Link>
            <Link
              className="text-sm font-medium text-slate-300 transition hover:text-white"
              href="/sign-in"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
