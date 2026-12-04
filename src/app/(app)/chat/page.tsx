import { requireActiveWorkspace } from '@/lib/onboarding/guard';
import { ChatScreen } from '@/components/chat/chat-screen';

// Signed-in page: wait for the session check rather than prerender a shell.
export const instant = false;

export default async function ChatPage() {
  await requireActiveWorkspace();

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-8">
      <ChatScreen />
    </div>
  );
}
