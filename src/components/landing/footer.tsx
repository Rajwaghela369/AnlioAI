import Image from 'next/image';
import Link from 'next/link';

export function Footer() {
  return (
    <footer className="border-t border-white/10">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-7 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5">
          <Image alt="" className="size-6 rounded-lg" height={24} src="/logo.png" width={24} />
          <span>© 2026 Anlio AI · MVP</span>
        </div>
        <div className="flex items-center gap-5">
          <Link className="transition hover:text-slate-200" href="/sign-in">
            Sign in
          </Link>
          <Link className="transition hover:text-[#33D8FB]" href="/sign-up">
            Try the MVP
          </Link>
        </div>
      </div>
    </footer>
  );
}
