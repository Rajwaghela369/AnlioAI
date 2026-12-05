import type { ChatMessage, Rating } from '@/lib/chat/store';
import { FeedbackButtons } from './feedback-buttons';
import { cn } from 'cn';

type Props = {
  conversationId: string;
  messages: ChatMessage[];
  onRated: (id: string, rating: Rating) => void;
  liveText: string | null;
  thinking: boolean;
  selectedId: string | null;
  onSelectAgent: (id: string) => void;
};

export function MessageList({
  conversationId,
  messages,
  onRated,
  liveText,
  thinking,
  selectedId,
  onSelectAgent,
}: Props) {
  return (
    <div className="min-h-96 space-y-4 rounded-xl border bg-muted/20 p-5">
      {messages.length === 0 && liveText === null ? (
        <p className="py-24 text-center text-sm text-muted-foreground">
          Send a message to see how the agent routes it, which records it reads and how it decides.
        </p>
      ) : null}
      {messages.map((message) => (
        <div
          className={cn('flex flex-col', message.role === 'customer' ? 'items-end' : 'items-start')}
          key={message.id}
        >
          <button
            className={cn(
              'max-w-[85%] rounded-2xl px-4 py-3 text-left text-sm whitespace-pre-wrap',
              message.role === 'customer'
                ? 'bg-primary text-primary-foreground'
                : message.role === 'outcome'
                  ? 'border border-amber-500/30 bg-amber-500/10'
                  : 'bg-muted',
              message.role === 'agent' && selectedId === message.id && 'ring-2 ring-ring',
            )}
            onClick={() => message.role === 'agent' && onSelectAgent(message.id)}
            type="button"
          >
            {message.role === 'outcome' ? (
              <span className="mb-1 block text-xs font-medium text-amber-700 dark:text-amber-300">
                Update from the team
              </span>
            ) : null}
            {message.hasImage ? (
              <span className="mb-1 block text-xs opacity-80">
                📎 Image sent (checked, not kept)
              </span>
            ) : null}
            {message.text}
          </button>
          {message.role === 'agent' ? (
            <FeedbackButtons
              conversationId={conversationId}
              messageId={message.id}
              onRated={(rating) => onRated(message.id, rating)}
              rating={message.feedback}
            />
          ) : null}
        </div>
      ))}
      {liveText !== null ? (
        <div className="flex justify-start">
          <div className="max-w-[85%] rounded-2xl bg-muted px-4 py-3 text-sm whitespace-pre-wrap">
            {liveText || (thinking ? 'Thinking…' : '')}
          </div>
        </div>
      ) : null}
    </div>
  );
}
