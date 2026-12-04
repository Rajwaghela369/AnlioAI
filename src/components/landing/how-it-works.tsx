import { Brain, Database, FileText, GitBranch, MessageCircle } from 'lucide-react';
import { Reveal } from './reveal';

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
        <Reveal className="mt-12" stagger>
          <div className="relative grid gap-7 md:grid-cols-5 md:gap-5">
            <div className="absolute bottom-0 left-4 top-0 w-px bg-[#33D8FB]/25 md:bottom-auto md:left-0 md:right-0 md:top-4 md:h-px md:w-auto" />
            {steps.map(({ number, title, description, icon: Icon }) => (
              <div key={number} className="relative flex gap-4 md:block md:text-center">
                <div className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-[#33D8FB] bg-[#151D40] text-xs font-semibold text-[#33D8FB]">
                  {number}
                </div>
                <div className="md:pt-5">
                  <Icon className="hidden size-4 text-[#8deaff] md:mx-auto md:block" />
                  <h3 className="mt-0 text-base font-semibold text-white md:mt-3">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-400">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
