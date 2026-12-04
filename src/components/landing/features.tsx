import { Brain, FileText, LockKeyhole, MessageSquare, RefreshCw, ShieldCheck } from 'lucide-react';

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
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ title, description, icon: Icon }) => (
            <article
              key={title}
              className="rounded-2xl border border-white/10 bg-[#151D40] p-6 transition hover:-translate-y-0.5 hover:border-[#33D8FB]/40"
            >
              <div className="flex size-10 items-center justify-center rounded-xl border border-[#33D8FB]/25 bg-[#33D8FB]/10 text-[#33D8FB]">
                <Icon className="size-5" />
              </div>
              <h3 className="mt-5 text-base font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">{description}</p>
            </article>
          ))}
        </div>

        <div className="mt-20 rounded-2xl border border-[#33D8FB]/20 bg-[#151D40] p-7 sm:p-10">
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
            <div className="flex flex-wrap gap-2 lg:max-w-xs lg:justify-end">
              {['Requests', 'Decisions', 'Staff & Roles', 'Decision Rules'].map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-[#33D8FB]/35 px-3 py-1.5 text-xs font-medium text-[#8deaff]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
