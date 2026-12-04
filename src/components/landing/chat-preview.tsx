import { CheckCircle2, MessageCircle } from 'lucide-react';

export function ChatPreview() {
  return (
    <div className="relative mx-auto w-full max-w-md">
      <div className="absolute -inset-8 rounded-full bg-[#33D8FB]/10 blur-3xl" />
      <div className="relative rounded-2xl border border-[#33D8FB]/20 bg-[#151D40] p-4 shadow-2xl shadow-[#05091c]/50 sm:p-5">
        <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-[#33D8FB]/15 text-[#33D8FB]">
              <MessageCircle className="size-4" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">Anlio support</p>
              <p className="text-xs text-slate-400">Online now</p>
            </div>
          </div>
          <span className="size-2 rounded-full bg-[#33D8FB] shadow-[0_0_10px_#33D8FB]" />
        </div>

        <div className="space-y-4 text-sm">
          <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-sm bg-white/10 px-4 py-3 text-slate-200">
            I paid for my package but I&apos;d like a refund.
          </div>
          <div className="max-w-[94%] rounded-2xl rounded-bl-sm border border-white/10 bg-[#0F1633] px-4 py-3 leading-6 text-slate-300">
            I&apos;ve passed this to our manager as a refund request. Refunds are only possible
            before the first application is submitted, so the team will review it and reply here.
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#33D8FB]/20 bg-[#33D8FB]/5 px-3 py-2.5 text-xs text-[#8deaff]">
          <CheckCircle2 className="size-4 shrink-0" />
          <span>Request created in Notion · Priority: Normal</span>
        </div>
      </div>
    </div>
  );
}
