'use client';

import { useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownEditor, type EditorTab } from './markdown-editor';
import {
  briefDraftSchema,
  continueBriefSchema,
  draftRequestSchema,
  MAX_BRIEF_CHARS,
  MAX_PDF_BYTES,
  type BriefDraft,
  type DescribeBusinessView,
} from '@/lib/onboarding/brief-types';

type Props = { view: DescribeBusinessView };

type EditableListProps = {
  label: string;
  values: string[];
  placeholder: string;
  addLabel?: string;
  onChange: (values: string[]) => void;
};

export function DescribeBusinessStep({ view }: Props) {
  const [sourceText, setSourceText] = useState(view.draft?.sourceText ?? '');
  const [editorTab, setEditorTab] = useState<EditorTab>(hasSavedText(view) ? 'preview' : 'write');
  const [draft, setDraft] = useState<BriefDraft | null>(view.draft);
  const [summary, setSummary] = useState(view.draft?.summary ?? '');
  const [rules, setRules] = useState(view.draft?.rules ?? []);
  const [tone, setTone] = useState(view.draft?.pack.tone ?? '');
  const [greeting, setGreeting] = useState(view.draft?.pack.greeting ?? '');
  const [languages, setLanguages] = useState((view.draft?.pack.languages ?? []).join(', '));
  const [maySay, setMaySay] = useState(view.draft?.pack.maySay ?? []);
  const [mustNotSay, setMustNotSay] = useState(view.draft?.pack.mustNotSay ?? []);
  const [error, setError] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [readingPdf, setReadingPdf] = useState(false);
  const [saving, setSaving] = useState(false);

  const draftEdited = draft ? JSON.stringify(currentDraft()) !== JSON.stringify(draft) : false;

  function currentDraft(): BriefDraft {
    return {
      sourceText: sourceText.trim(),
      summary: summary.trim(),
      rules: cleanList(rules),
      pack: {
        tone: tone.trim(),
        greeting: greeting.trim(),
        languages: languages
          .split(',')
          .map((language) => language.trim())
          .filter(Boolean),
        maySay: cleanList(maySay),
        mustNotSay: cleanList(mustNotSay),
      },
    };
  }

  function applyDraft(next: BriefDraft) {
    setDraft(next);
    setSourceText(next.sourceText);
    setSummary(next.summary);
    setRules(next.rules);
    setTone(next.pack.tone);
    setGreeting(next.pack.greeting);
    setLanguages(next.pack.languages.join(', '));
    setMaySay(next.pack.maySay);
    setMustNotSay(next.pack.mustNotSay);
  }

  async function readPdf(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    if (file.type !== 'application/pdf') {
      setError('Choose a PDF file.');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setError('That PDF is too large. Keep it under 5 MB.');
      return;
    }
    if (sourceText.trim() && !window.confirm('Replace the text you have written?')) return;
    setReadingPdf(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch('/api/onboarding/brief/extract', {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not read that PDF. Try again.'));
        return;
      }
      const body: unknown = await response.json();
      if (!isTextResponse(body)) {
        setError('The PDF reader returned an unexpected response. Try again.');
        return;
      }
      setSourceText(body.text.slice(0, MAX_BRIEF_CHARS));
      setEditorTab('preview');
    } catch {
      setError('We could not reach the PDF reader. Check your connection and try again.');
    } finally {
      setReadingPdf(false);
    }
  }

  async function draftWithAi() {
    setError('');
    const parsedRequest = draftRequestSchema.safeParse({ text: sourceText });
    if (!parsedRequest.success) {
      setError(parsedRequest.error.issues[0]?.message ?? 'Write a few sentences first.');
      return;
    }
    if (draftEdited && !window.confirm('Replace the edits in this draft?')) return;
    setDrafting(true);
    try {
      const response = await fetch('/api/onboarding/brief/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsedRequest.data),
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not draft this yet. Try again.'));
        return;
      }
      const parsedDraft = briefDraftSchema.safeParse(await response.json());
      if (!parsedDraft.success) {
        setError('The AI returned an unexpected draft. Try again.');
        return;
      }
      applyDraft(parsedDraft.data);
    } catch {
      setError('We could not reach the AI draft service. Check your connection and try again.');
    } finally {
      setDrafting(false);
    }
  }

  async function continueSetup() {
    setError('');
    const parsed = continueBriefSchema.safeParse({ brief: currentDraft() });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the business details and try again.');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/onboarding/brief/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        setError(await responseError(response, 'We could not save this step. Try again.'));
        return;
      }
      const body: unknown = await response.json();
      if (!isNextResponse(body)) {
        setError('We could not find the next onboarding step. Try again.');
        return;
      }
      window.location.assign(body.next);
    } catch {
      setError('We could not save this step. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="mx-auto w-full max-w-3xl">
      <CardHeader className="gap-2">
        <CardTitle className="text-2xl">Describe your business</CardTitle>
        <CardDescription>
          Give Anlio AI the context it needs to support your customers well.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <section className="space-y-4">
          <div>
            <h2 className="font-medium">1. Tell us about your business</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Cover what you do, who your customers are, how support works, rules like refunds or
              approvals, your tone, and the languages you use.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="business-description">Business description</Label>
            <MarkdownEditor
              id="business-description"
              value={sourceText}
              onChange={setSourceText}
              tab={editorTab}
              onTabChange={setEditorTab}
              maxLength={MAX_BRIEF_CHARS}
              placeholder={PLACEHOLDER}
            />
            <p className="text-right text-xs text-muted-foreground">
              {sourceText.length.toLocaleString()} / {MAX_BRIEF_CHARS.toLocaleString()}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="business-pdf">Or upload a PDF</Label>
            <Input
              id="business-pdf"
              type="file"
              accept="application/pdf"
              onChange={readPdf}
              disabled={readingPdf}
            />
            <p className="text-xs text-muted-foreground">We only keep the text, not the file.</p>
          </div>
          <Button type="button" onClick={draftWithAi} disabled={drafting || readingPdf}>
            {drafting
              ? 'Drafting… usually 20 seconds, up to 2 minutes when the AI is busy'
              : 'Draft with AI'}
          </Button>
        </section>

        {draft ? (
          <>
            <Separator />
            <section className="space-y-5">
              <h2 className="font-medium">2. Business summary</h2>
              <div className="space-y-2">
                <Label htmlFor="business-summary">Summary</Label>
                <Textarea
                  id="business-summary"
                  value={summary}
                  onChange={(event) => setSummary(event.target.value)}
                />
              </div>
              <EditableList
                label="Rules"
                values={rules}
                placeholder="Add a business rule"
                onChange={setRules}
              />
              <div className="space-y-4">
                <h3 className="font-medium">Business pack</h3>
                <Field label="Tone" value={tone} onChange={setTone} />
                <Field label="Greeting" value={greeting} onChange={setGreeting} />
                <div className="space-y-2">
                  <Label htmlFor="languages">Languages</Label>
                  <Input
                    id="languages"
                    value={languages}
                    onChange={(event) => setLanguages(event.target.value)}
                    placeholder="English, German"
                  />
                  <div className="flex flex-wrap gap-2">
                    {languages
                      .split(',')
                      .map((language) => language.trim())
                      .filter(Boolean)
                      .map((language) => (
                        <Badge key={language} variant="secondary">
                          {language}
                        </Badge>
                      ))}
                  </div>
                </div>
                <EditableList
                  label="The agent may talk about"
                  values={maySay}
                  placeholder="Add a topic"
                  addLabel="+ Add item"
                  onChange={setMaySay}
                />
                <EditableList
                  label="The agent must never"
                  values={mustNotSay}
                  placeholder="Add a boundary"
                  addLabel="+ Add item"
                  onChange={setMustNotSay}
                />
              </div>
            </section>
          </>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {draft ? (
          <Button className="w-full" type="button" onClick={continueSetup} disabled={saving}>
            {saving ? 'Saving…' : 'Continue'}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = label.toLowerCase().replaceAll(' ', '-');
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function EditableList({
  label,
  values,
  placeholder,
  addLabel = '+ Add rule',
  onChange,
}: EditableListProps) {
  function update(index: number, value: string) {
    onChange(values.map((item, itemIndex) => (itemIndex === index ? value : item)));
  }

  function remove(index: number) {
    onChange(values.filter((_, itemIndex) => itemIndex !== index));
  }

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <div className="space-y-2">
        {values.map((value, index) => (
          <div className="flex gap-2" key={`${label}-${index}`}>
            <Input
              aria-label={`${label} ${index + 1}`}
              value={value}
              placeholder={placeholder}
              onChange={(event) => update(index, event.target.value)}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => remove(index)}>
              Remove
            </Button>
          </div>
        ))}
      </div>
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange([...values, ''])}>
        {addLabel}
      </Button>
    </div>
  );
}

function cleanList(values: string[]) {
  return values.map((value) => value.trim()).filter(Boolean);
}

function isTextResponse(value: unknown): value is { text: string } {
  return (
    typeof value === 'object' && value !== null && 'text' in value && typeof value.text === 'string'
  );
}

function isNextResponse(value: unknown): value is { next: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'next' in value &&
    typeof value.next === 'string' &&
    value.next.length > 0
  );
}

function hasSavedText(view: DescribeBusinessView) {
  return Boolean(view.draft?.sourceText.trim());
}

const PLACEHOLDER = `## What we do
We help …

## Our customers
…

## Our rules
- Refunds over €200 need a manager's approval
- …

## How we sound
Friendly and clear. We answer in English and …`;

async function responseError(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string' &&
      body.error
    )
      return body.error;
  } catch {
    return fallback;
  }
  return fallback;
}
