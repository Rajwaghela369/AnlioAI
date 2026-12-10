'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';

export function LandingNav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 12);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  return (
    <header
      className={`sticky top-0 z-30 border-b transition-colors duration-300 ${
        scrolled
          ? 'border-white/10 bg-[#0F1633]/85 backdrop-blur-xl'
          : 'border-transparent bg-transparent'
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <Link className="flex items-center gap-2.5" href="/">
          <Image
            alt=""
            className="size-9 rounded-xl"
            height={36}
            priority
            src="/logo.png"
            width={36}
          />
          <span className="text-base font-semibold tracking-tight text-white">Anlio AI</span>
        </Link>

        <nav className="hidden items-center gap-8 text-sm text-slate-300 md:flex" aria-label="Main">
          <a className="transition-colors hover:text-[#33D8FB]" href="#how">
            How it works
          </a>
          <a className="transition-colors hover:text-[#33D8FB]" href="#scope">
            What&apos;s included
          </a>
        </nav>

        <div className="flex items-center gap-3 text-sm">
          <Link className="text-slate-300 transition-colors hover:text-white" href="/sign-in">
            Sign in
          </Link>
          <Link
            className="inline-flex items-center justify-center rounded-full bg-[#33D8FB] px-4 py-2 font-semibold text-[#0F1633] shadow-[0_0_24px_rgba(51,216,251,0.2)] transition hover:bg-[#7be7ff]"
            href="/sign-up"
          >
            Try the MVP
          </Link>
        </div>
      </div>
    </header>
  );
}
