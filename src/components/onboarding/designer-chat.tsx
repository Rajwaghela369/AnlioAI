'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { MAX_CHAT_CHARS, type ChatTurn, type OntologyDraft } from '@/lib/onboarding/ontology-types';

const EXAMPLES = [
  'Rename VisaCase to Visa',
  "Faq is not a policy, it's just general knowledge",
  'Remove the notes field from applications',
];

type Props = {
  draft: OntologyDraft;
  pending: boolean;
  chatPending: boolean;
  liveText: string;
  liveNotes: string[];
  error?: string;
  onSend: (message: string) => Promise<boolean>;
};

export function DesignerChat({
  draft,
  pending,
  chatPending,
  liveText,
  liveNotes,
  error,
  onSend,
}: Props) {
  const [message, setMessage] = useState('');
  const [optimistic, setOptimistic] = useState<ChatTurn | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [draft.chat, liveNotes, liveText, optimistic, pending]);

  async function send() {
    const trimmed = message.trim();
    if (!trimmed || pending || trimmed.length > MAX_CHAT_CHARS) {
      return;
    }
    setMessage('');
    setOptimistic({ role: 'owner', text: trimmed, at: new Date().toISOString() });
    const sent = await onSend(trimmed);
    setOptimistic(null);
    if (!sent) {
      setMessage(trimmed);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <div className="flex h-[640px] flex-col overflow-hidden rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <p className="font-medium">Chat with the designer</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Ask for changes in plain language. The map updates after each approved change.
        </p>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {!draft.chat.length && !optimistic ? (
          <div className="space-y-3 rounded-lg bg-muted/40 p-3 text-sm">
            <p className="font-medium">Try asking the designer to…</p>
            <div className="space-y-2">
              {EXAMPLES.map((example) => (
                <button
                  className="block w-full rounded-md border bg-background px-3 py-2 text-left transition-colors hover:bg-muted"
                  key={example}
                  type="button"
                  onClick={() => setMessage(example)}
                  disabled={pending}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {draft.chat.map((turn, index) => (
          <ChatBubble key={`${turn.at}-${index}`} turn={turn} />
        ))}
        {optimistic ? <ChatBubble turn={optimistic} /> : null}
        {chatPending ? <LiveChatBubble text={liveText} notes={liveNotes} /> : null}
        <div ref={messagesEndRef} />
      </div>
      {error ? (
        <Alert className="mx-4 mb-3" variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="border-t p-4">
        <Textarea
          aria-label="Message the ontology designer"
          className="min-h-20 resize-none"
          maxLength={MAX_CHAT_CHARS}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Describe a change to your map…"
          value={message}
          disabled={pending}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {message.length}/{MAX_CHAT_CHARS} · Enter to send, Shift+Enter for a new line
          </span>
          <Button type="button" onClick={() => void send()} disabled={pending || !message.trim()}>
            Send
          </Button>
        </div>
      </div>
    </div>
  );
}

function LiveChatBubble({ text, notes }: { text: string; notes: string[] }) {
  const hasLiveContent = text.length > 0 || notes.length > 0;
  return (
    <div className="flex justify-start">
      <div className="max-w-[90%] rounded-2xl bg-muted px-3 py-2 text-sm text-foreground">
        <div className="whitespace-pre-wrap">
          {hasLiveContent ? text : 'Designer is working…'}
          {hasLiveContent ? <span className="ml-1 animate-pulse">▌</span> : null}
        </div>
        {notes.length ? (
          <div className="mt-2 space-y-1 text-xs text-muted-foreground">
            {notes.map((note, index) => (
              <p key={`${note}-${index}`}>{note}</p>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ChatBubble({ turn }: { turn: ChatTurn }) {
  const owner = turn.role === 'owner';
  return (
    <div className={`flex ${owner ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
          owner ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
        }`}
      >
        {turn.text}
      </div>
    </div>
  );
}
