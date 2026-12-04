import { Brain, Database, FileText, GitBranch, MessageCircle } from 'lucide-react';

const steps = [
  { number: '01', title: 'Connect your data', description: 'Supabase, read-only.', icon: Database },
  {
    number: '02',
    title: 'Describe your business',
    description: 'Tone and rules in plain sentences.',
    icon: FileText,
  },
  {
    number: '03',
    title: 'Review the map',
    description: 'Which tables mean customers, orders, products.',
    icon: GitBranch,
  },
  {
    number: '04',
    title: 'Build the brain',
    description: 'Your records become memory.',
    icon: Brain,
  },
  {
    number: '05',
    title: 'Go live',
    description: 'Chat answers; requests land in Notion.',
    icon: MessageCircle,
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="border-y border-white/10 bg-[#151D40] py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#33D8FB]">
            How it works
          </p>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            From your records to useful conversations.
          </h2>
          <p className="mt-4 leading-7 text-slate-400">
            Set up the context once. Anlio AI uses it to answer the everyday questions and route the
            important ones.
          </p>
        </div>
        <div className="mt-12 grid gap-3 md:grid-cols-5">
          {steps.map(({ number, title, description, icon: Icon }) => (
            <div
              key={number}
              className="rounded-2xl border border-white/10 bg-[#0F1633]/60 p-5 transition hover:border-[#33D8FB]/35"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-widest text-[#33D8FB]">
                  {number}
                </span>
                <Icon className="size-5 text-slate-400" />
              </div>
              <h3 className="mt-8 text-base font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">{description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
