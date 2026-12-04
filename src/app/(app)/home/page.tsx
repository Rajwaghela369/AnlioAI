import { requireActiveWorkspace } from '@/lib/onboarding/guard';
import { getHomeView } from '@/lib/home/home';
import { InsightsCard } from '@/components/home/insights-card';
import { RulesCard } from '@/components/home/rules-card';
import { buttonVariants } from '@/components/ui/button';
import Link from 'next/link';

// Signed-in page: wait for the session check rather than prerender a shell.
export const instant = false;

export default async function HomePage() {
  const { workspace } = await requireActiveWorkspace();
  const view = await getHomeView(workspace.id);

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your business home</h1>
        <p className="text-muted-foreground">
          Your support agent uses your data, your brain and the rules your team keeps in Notion.
        </p>
        <Link className={buttonVariants({ className: 'mt-3' })} href="/chat">
          Open customer chat
        </Link>
      </div>

      <RulesCard view={view} />
      <InsightsCard view={view} />
    </div>
  );
}
