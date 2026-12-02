'use client';

import { useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bold, Heading2, List } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type EditorTab = 'write' | 'preview';

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  tab: EditorTab;
  onTabChange: (tab: EditorTab) => void;
  maxLength: number;
  placeholder?: string;
};

/** Markdown text box with Write / Preview tabs and a small formatting toolbar. */
export function MarkdownEditor({
  id,
  value,
  onChange,
  tab,
  onTabChange,
  maxLength,
  placeholder,
}: Props) {
  const textarea = useRef<HTMLTextAreaElement>(null);

  function wrapSelection(before: string, after = before) {
    const el = textarea.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    const selected = value.slice(start, end) || 'text';
    onChange(value.slice(0, start) + before + selected + after + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  }

  function prefixLines(prefix: string) {
    const el = textarea.current;
    if (!el) return;
    const start = value.lastIndexOf('\n', el.selectionStart - 1) + 1;
    const end = el.selectionEnd;
    const block = value
      .slice(start, end)
      .split('\n')
      .map((line) => (line.startsWith(prefix) ? line : prefix + line))
      .join('\n');
    onChange(value.slice(0, start) + block + value.slice(end));
    requestAnimationFrame(() => el.focus());
  }

  return (
    <div className="overflow-hidden rounded-lg border bg-background">
      <div className="flex items-center justify-between border-b bg-muted/40 px-2 py-1.5">
        <div className="flex gap-1" role="tablist">
          {(['write', 'preview'] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              onClick={() => onTabChange(name)}
              className={cn(
                'rounded-md px-3 py-1 text-sm capitalize',
                tab === name ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        {tab === 'write' ? (
          <div className="flex gap-1">
            <ToolButton label="Heading" onClick={() => prefixLines('## ')}>
              <Heading2 className="size-4" />
            </ToolButton>
            <ToolButton label="Bold" onClick={() => wrapSelection('**')}>
              <Bold className="size-4" />
            </ToolButton>
            <ToolButton label="Bulleted list" onClick={() => prefixLines('- ')}>
              <List className="size-4" />
            </ToolButton>
          </div>
        ) : null}
      </div>

      {tab === 'write' ? (
        <textarea
          id={id}
          ref={textarea}
          value={value}
          maxLength={maxLength}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="block min-h-72 w-full resize-y bg-transparent p-4 font-mono text-sm leading-6 outline-none"
        />
      ) : (
        <div className="max-h-[32rem] min-h-72 overflow-y-auto p-5">
          {value.trim() ? (
            <article className="prose prose-sm max-w-none prose-headings:font-semibold prose-table:text-sm">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{value}</ReactMarkdown>
            </article>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>
          )}
        </div>
      )}
    </div>
  );
}

function ToolButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-8"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
