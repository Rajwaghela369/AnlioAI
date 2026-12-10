import { Reveal } from './reveal';

const nodes = [
  'Customer asks',
  'Agent looks it up',
  'Your rules check it',
  'Request in Notion',
  'Your team decides',
];

export function FlowStrip() {
  return (
    <section className="border-y border-white/10 bg-[#151D40]/70 py-10 sm:py-12">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal>
          <div className="relative">
            <div className="lp-flow-line absolute left-[10%] right-[10%] top-3 hidden h-px md:block" />
            <div className="lp-flow-line absolute bottom-3 left-3 top-3 w-px md:hidden" />
            <div className="relative grid gap-6 md:grid-cols-5 md:gap-4">
              {nodes.map((node) => (
                <div
                  key={node}
                  className="relative flex items-center gap-4 md:block md:text-center"
                >
                  <span className="flex size-6 shrink-0 items-center md:mx-auto justify-center rounded-full border border-[#33D8FB]/50 bg-[#151D40] text-[10px] text-[#33D8FB]">
                    <span className="size-1.5 rounded-full bg-[#33D8FB]" />
                  </span>
                  <p className="text-sm font-medium text-slate-200 md:mt-3">{node}</p>
                </div>
              ))}
              <span className="lp-flow-dot absolute top-2 hidden size-2 -translate-x-1/2 rounded-full bg-[#33D8FB] shadow-[0_0_12px_#33D8FB] md:block" />
              <span className="lp-flow-dot absolute left-3 top-0 size-2 -translate-x-1/2 rounded-full bg-[#33D8FB] shadow-[0_0_12px_#33D8FB] md:hidden" />
            </div>
          </div>
        </Reveal>
        <p className="mt-7 text-center text-xs text-slate-400 md:mt-8">
          Then the answer comes back to the customer.
        </p>
      </div>
    </section>
  );
}
