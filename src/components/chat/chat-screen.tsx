'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { ChatMessage } from '@/lib/chat/store';
import { MAX_MESSAGE_CHARS, type Persona, type TurnInspection } from '@/lib/frontline/types';
import { ChatHeader } from './chat-header';
import { responseError, addMessages } from './chat-utils';
import { DecisionInspector } from './decision-inspector';
import { MessageList } from './message-list';

type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'replace'; text: string }
  | { type: 'done'; message: ChatMessage; inspection: TurnInspection }
  | { type: 'error'; error: string };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** A plain JSON body, or a form when an image goes with the message. */
function messageBody(text: string, image: File | null): RequestInit {
  if (!image) {
    return { body: JSON.stringify({ text }), headers: { 'Content-Type': 'application/json' } };
  }
  const form = new FormData();
  form.set('text', text);
  form.set('image', image);
  return { body: form };
}

export function ChatScreen() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [persona, setPersona] = useState('');
  const [personaError, setPersonaError] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [liveText, setLiveText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [inspections, setInspections] = useState<Record<string, TurnInspection>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadPersonas() {
      try {
        const response = await fetch('/api/chat/personas');
        if (!response.ok)
          throw new Error(await responseError(response, 'We could not load personas.'));
        const body = (await response.json()) as { personas: Persona[] };
        if (!cancelled) setPersonas(body.personas);
      } catch (reason) {
        if (!cancelled)
          setPersonaError(reason instanceof Error ? reason.message : 'We could not load personas.');
      }
    }
    void loadPersonas();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadMessages = useCallback(async (id: string, after?: string) => {
    const query = after ? `?after=${encodeURIComponent(after)}` : '';
    const response = await fetch(`/api/chat/conversations/${id}/messages${query}`);
    if (!response.ok) throw new Error(await responseError(response, 'We could not load messages.'));
    const body = (await response.json()) as { messages: ChatMessage[] };
    setMessages((current) => addMessages(current, body.messages));
  }, []);

  useEffect(() => {
    if (!conversationId || sending) return;
    const interval = window.setInterval(() => {
      const last = messages.at(-1)?.id;
      void loadMessages(conversationId, last).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [conversationId, loadMessages, messages, sending]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveText]);

  async function startChat() {
    setStarting(true);
    setError('');
    try {
      const response = await fetch('/api/chat/conversations', {
        body: JSON.stringify({ customerKey: persona }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });
      if (!response.ok)
        throw new Error(await responseError(response, 'We could not start the chat.'));
      const body = (await response.json()) as { conversationId: string };
      setConversationId(body.conversationId);
      setMessages([]);
      setInspections({});
      setSelectedId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'We could not start the chat.');
    } finally {
      setStarting(false);
    }
  }

  function newChat() {
    setConversationId(null);
    setMessages([]);
    setInspections({});
    setSelectedId(null);
    setError('');
    setText('');
    setImage(null);
  }

  function pickImage(file: File | undefined) {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setError('Send a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Images can be up to 5 MB.');
      return;
    }
    setError('');
    setImage(file);
  }

  async function sendMessage() {
    const messageText = text.trim();
    const messageImage = image;
    if (!conversationId || (!messageText && !messageImage) || sending) return;

    const optimisticId = `optimistic-${Date.now()}`;
    setMessages((current) => [
      ...current,
      {
        createdAt: new Date().toISOString(),
        id: optimisticId,
        role: 'customer',
        text: messageText,
        hasImage: Boolean(messageImage),
        feedback: null,
      },
    ]);
    setText('');
    setImage(null);
    setSending(true);
    setLiveText('');
    setError('');

    try {
      const response = await fetch(`/api/chat/conversations/${conversationId}/messages`, {
        ...messageBody(messageText, messageImage),
        method: 'POST',
      });
      if (!response.ok)
        throw new Error(await responseError(response, 'We could not send your message.'));
      if (!response.body) throw new Error('The reply was cut off. Please send your message again.');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = false;
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === 'text') setLiveText((current) => `${current ?? ''}${event.text}`);
          if (event.type === 'replace') setLiveText(event.text);
          if (event.type === 'error') throw new Error(event.error);
          if (event.type === 'done') {
            completed = true;
            // The customer's bubble stays; the server saved it before the reply started.
            setMessages((current) => [...current, event.message]);
            setInspections((current) => ({ ...current, [event.message.id]: event.inspection }));
            setSelectedId(event.message.id);
            setLiveText(null);
          }
        }
        if (done) break;
      }
      if (!completed) throw new Error('The reply was cut off. Please send your message again.');
    } catch (reason) {
      setMessages((current) => current.filter((message) => message.id !== optimisticId));
      setText(messageText);
      setImage(messageImage);
      setLiveText(null);
      setError(
        reason instanceof TypeError
          ? 'We could not reach Anlio AI. Check your connection and try again.'
          : reason instanceof Error
            ? reason.message
            : 'We could not send your message.',
      );
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  const latestInspection = selectedId ? inspections[selectedId] : null;

  return (
    <div className="space-y-8">
      <ChatHeader
        error={personaError}
        loading={!personas.length && !personaError}
        onNew={newChat}
        onSelect={setPersona}
        onStart={() => void startChat()}
        open={Boolean(conversationId)}
        pending={starting}
        personas={personas}
        selected={persona}
      />
      {conversationId ? (
        <>
          <p className="text-sm text-muted-foreground">You are chatting with an AI assistant.</p>
          <div className="grid items-start gap-8 md:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
            <div className="space-y-4">
              <MessageList
                conversationId={conversationId}
                messages={messages}
                onRated={(id, rating) =>
                  setMessages((current) =>
                    current.map((m) => (m.id === id ? { ...m, feedback: rating } : m)),
                  )
                }
                liveText={liveText}
                onSelectAgent={setSelectedId}
                selectedId={selectedId}
                thinking={sending}
              />
              {error ? (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
              <div className="space-y-2">
                <Textarea
                  disabled={sending}
                  maxLength={MAX_MESSAGE_CHARS}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about an order, a request, or anything else…"
                  value={text}
                />
                {image ? (
                  <div className="flex w-fit items-center gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-xs">
                    <span>📎 {image.name}</span>
                    <button
                      className="text-muted-foreground hover:text-foreground"
                      disabled={sending}
                      onClick={() => setImage(null)}
                      type="button"
                    >
                      Remove
                    </button>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-muted-foreground">
                    {text.length}/{MAX_MESSAGE_CHARS} · Images are checked, then not kept.
                  </span>
                  <input
                    accept={IMAGE_TYPES.join(',')}
                    className="hidden"
                    onChange={(event) => pickImage(event.target.files?.[0])}
                    ref={fileRef}
                    type="file"
                  />
                  <Button
                    className="ml-auto"
                    disabled={sending}
                    onClick={() => fileRef.current?.click()}
                    type="button"
                    variant="outline"
                  >
                    Attach image
                  </Button>
                  <Button
                    disabled={sending || (!text.trim() && !image)}
                    onClick={() => void sendMessage()}
                    type="button"
                  >
                    {sending ? 'Sending…' : 'Send'}
                  </Button>
                </div>
              </div>
              <div ref={bottomRef} />
            </div>
            <DecisionInspector inspection={latestInspection ?? null} />
          </div>
        </>
      ) : null}
    </div>
  );
}
