import { Brain, FileText, LockKeyhole, MessageSquare, RefreshCw, ShieldCheck } from 'lucide-react';
import { Reveal } from './reveal';

const features = [
  {
    title: 'Answers from your records',
    description:
      "Looks up the customer's own orders, applications or bookings, never anyone else's.",
    icon: Brain,
  },
  {
    title: 'Your rules, read live',
    description: 'Rules are plain sentences in Notion; change one and the agent follows it.',
    icon: RefreshCw,
  },
  {
    title: 'People decide outcomes',
    description:
      'Refunds, approvals and exceptions become requests for your team; the agent never promises.',
    icon: ShieldCheck,
  },
  {
    title: 'A brief on every request',
    description:
      'The facts, the rule that applies and a suggested next step, written into the request.',
    icon: FileText,
  },
  {
    title: 'Closes the loop',
    description:
      'When you set a request to Done, the customer gets the update in chat and the agent remembers it.',
    icon: MessageSquare,
  },
  {
    title: 'Private by design',
    description:
      'Read-only database access, only normal fields, each customer sees only their own data.',
    icon: LockKeyhole,
  },
];

export function Features() {
  return (
    <section id="features" className="bg-[#0F1633] py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="max-w-xl">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#33D8FB]">
            Features
          </p>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Helpful by default. Careful where it matters.
          </h2>
        </div>
        <Reveal className="mt-12" stagger>
          <div className="grid gap-4 lg:grid-cols-4">
            <FeatureCard feature={features[0]} className="lg:col-span-2" />
            <FeatureCard
              feature={features[1]}
              className="lg:col-span-2 lg:row-span-2"
              visual="rules"
            />
            <FeatureCard feature={features[2]} className="lg:col-span-2" />
            <FeatureCard feature={features[3]} className="lg:col-span-2" visual="brief" />
            <FeatureCard feature={features[4]} />
            <FeatureCard feature={features[5]} />
          </div>
        </Reveal>

        <Reveal className="mt-20">
          <div className="rounded-2xl border border-[#33D8FB]/20 bg-[#151D40] p-7 sm:p-10">
            <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
              <div className="max-w-2xl">
                <h3 className="text-2xl font-semibold tracking-tight text-white">
                  Your back office stays yours.
                </h3>
                <p className="mt-3 leading-7 text-slate-400">
                  Anlio AI works inside the Notion page you share: Requests, Decisions, Staff &amp;
                  Roles and Decision Rules. Your team keeps working where they already work.
                </p>
              </div>
              <div className="relative flex flex-col gap-2 pl-8 lg:min-w-72">
                <div className="lp-office-line absolute bottom-7 left-2 top-7 w-px" />
                <div className="mb-1 flex items-center gap-2 text-xs font-medium text-[#8deaff]">
                  <span className="flex size-5 items-center justify-center rounded-md bg-[#33D8FB] text-[10px] font-bold text-[#0F1633]">
                    A
                  </span>
                  Anlio AI
                </div>
                {['Requests', 'Decisions', 'Staff & Roles', 'Decision Rules'].map((name, index) => (
                  <div
                    key={name}
                    className="relative flex items-center gap-3 rounded-lg border border-white/10 bg-[#0F1633] px-3 py-2 text-xs text-slate-300 shadow-lg shadow-[#05091c]/20"
                  >
                    <span className="absolute -left-[1.65rem] size-2 rounded-full bg-[#33D8FB] shadow-[0_0_10px_rgba(51,216,251,0.5)]" />
                    <span className="flex size-5 items-center justify-center rounded bg-[#33D8FB]/10 text-[10px] text-[#8deaff]">
                      {index + 1}
                    </span>
                    {name}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

type FeatureCardProps = {
  feature: (typeof features)[number];
  className?: string;
  visual?: 'brief' | 'rules';
};

function FeatureCard({ feature, className = '', visual }: FeatureCardProps) {
  const { title, description, icon: Icon } = feature;

  return (
    <article
      className={`${className} rounded-2xl border border-[#33D8FB]/15 bg-gradient-to-br from-[#33D8FB]/[0.06] to-[#151D40] p-6 transition hover:-translate-y-0.5 hover:border-[#33D8FB]/45 hover:shadow-[0_12px_35px_rgba(51,216,251,0.08)]`}
    >
      <div className="flex size-10 items-center justify-center rounded-xl border border-[#33D8FB]/25 bg-[#33D8FB]/10 text-[#33D8FB]">
        <Icon className="size-5" />
      </div>
      <h3 className="mt-5 text-base font-semibold text-white">{title}</h3>
      <p className="mt-2 max-w-xl text-sm leading-6 text-slate-300">{description}</p>
      {visual === 'brief' && <CaseBrief />}
      {visual === 'rules' && <RulesList />}
    </article>
  );
}

function CaseBrief() {
  return (
    <div className="mt-6 rounded-xl border border-white/10 bg-[#0F1633]/80 p-4">
      <p className="text-xs font-semibold text-white">Case brief</p>
      <div className="mt-3 space-y-2 font-mono text-[10px] leading-4 text-slate-400">
        <p>A-1042 · submitted 2026-09-10</p>
        <p>Rule: Refunds only before the first application</p>
        <p>Next step: check the rule</p>
      </div>
    </div>
  );
}

function RulesList() {
  return (
    <div className="mt-6 space-y-2">
      {[
        'Refunds need a staff review.',
        'Use the customer’s own records.',
        'Escalate exceptions to a manager.',
      ].map((rule) => (
        <div
          key={rule}
          className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-[#0F1633]/70 px-3 py-2.5 text-xs leading-5 text-slate-300"
        >
          <span>{rule}</span>
          <span className="shrink-0 rounded-full bg-[#33D8FB]/10 px-2 py-0.5 text-[10px] text-[#8deaff]">
            Active
          </span>
        </div>
      ))}
    </div>
  );
}
