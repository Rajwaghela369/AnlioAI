import { Check, Clock } from 'lucide-react';
import { Reveal } from './reveal';

const included = [
  "Web chat that answers from each customer's own records",
  'Your rules in plain sentences, kept in Notion',
  'Refunds, approvals and exceptions become Notion requests with a short brief',
  'The customer is updated in chat when your team finishes a request',
  'English and German',
  'Read-only database access; the agent never changes records or moves money',
];

const notYet = [
  'Data sources other than Supabase',
  'Other channels: WhatsApp, email, voice',
  'Staff accounts and billing',
  'Other languages',
];

export function Scope() {
  return (
    <section id="scope" className="bg-[#0F1633] py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#33D8FB]">
          What&apos;s included
        </p>
        <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          What the MVP does today.
        </h2>
        <Reveal className="mt-12" stagger>
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <ScopeList title="In the MVP" items={included} icon="check" />
            <ScopeList title="Not yet" items={notYet} icon="clock" />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

type ScopeListProps = {
  title: string;
  items: string[];
  icon: 'check' | 'clock';
};

function ScopeList({ title, items, icon }: ScopeListProps) {
  const Icon = icon === 'check' ? Check : Clock;
  const iconColor = icon === 'check' ? 'text-[#33D8FB]' : 'text-slate-500';

  return (
    <article className="rounded-2xl border border-[#33D8FB]/15 bg-gradient-to-br from-[#33D8FB]/[0.06] to-[#151D40] p-6">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <ul className="mt-5 space-y-3">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3 text-sm leading-6 text-slate-300">
            <Icon className={`mt-1 size-4 shrink-0 ${iconColor}`} />
            {item}
          </li>
        ))}
      </ul>
    </article>
  );
}
