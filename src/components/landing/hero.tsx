import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { ChatPreview } from './chat-preview';

export function Hero() {
  return (
    <section className="relative">
      <div className="lp-grid absolute inset-x-0 top-0 h-[680px]" />
      <div className="lp-glow absolute right-[10%] top-16 size-[28rem] rounded-full bg-[#33D8FB]/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-24 pt-20 sm:px-8 sm:pt-28 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 lg:pb-32">
        <div>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#33D8FB]/25 bg-[#33D8FB]/8 px-3 py-1.5 text-xs font-medium text-[#8deaff]">
            <span className="size-1.5 rounded-full bg-[#33D8FB]" />
            MVP · early preview
          </div>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.06] tracking-[-0.05em] text-white sm:text-6xl lg:text-7xl">
            An AI support agent built from{' '}
            <span className="bg-gradient-to-r from-[#33D8FB] to-white bg-clip-text text-transparent">
              your own data
            </span>
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">
            Anlio AI reads your Supabase data (read-only) and answers customers in a web chat.
            Anything that needs a decision goes to your team in Notion.
          </p>
          <p className="mt-4 max-w-2xl rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-6 text-slate-300">
            This is a working MVP for testing, not a finished product. Expect rough edges; your
            feedback shapes what comes next.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#33D8FB] px-5 py-3 text-sm font-semibold text-[#0F1633] shadow-[0_0_28px_rgba(51,216,251,0.22)] transition hover:bg-[#7be7ff]"
              href="/sign-up"
            >
              Try the MVP
              <ArrowRight className="size-4" />
            </Link>
            <a
              className="inline-flex items-center justify-center rounded-full border border-white/15 px-5 py-3 text-sm font-medium text-white transition hover:border-[#33D8FB]/50 hover:text-[#8deaff]"
              href="#scope"
            >
              What&apos;s included
            </a>
          </div>
        </div>
        <ChatPreview />
      </div>
    </section>
  );
}
