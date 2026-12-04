import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { Persona } from '@/lib/frontline/types';

type Props = {
  personas: Persona[];
  selected: string;
  loading: boolean;
  error: string;
  pending: boolean;
  open: boolean;
  onSelect: (value: string) => void;
  onStart: () => void;
  onNew: () => void;
};

export function ChatHeader({
  personas,
  selected,
  loading,
  error,
  pending,
  open,
  onSelect,
  onStart,
  onNew,
}: Props) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Customer chat</h1>
          <p className="max-w-2xl text-muted-foreground">
            Play one of your customers. Replies come from your data, your brain and your rules;
            requests go to your Notion.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <label className="min-w-52 space-y-1.5 text-sm">
            <span className="text-muted-foreground">Customer persona</span>
            <Select
              disabled={loading || pending}
              onChange={(event) => onSelect(event.target.value)}
              value={selected}
            >
              <option value="">{loading ? 'Loading personas…' : 'Choose a persona'}</option>
              {personas.map((persona) => (
                <option key={persona.key} value={persona.key}>
                  {persona.label}
                </option>
              ))}
            </Select>
          </label>
          {open ? (
            <Button disabled={pending} onClick={onNew} type="button" variant="outline">
              New chat
            </Button>
          ) : (
            <Button disabled={!selected || pending} onClick={onStart} type="button">
              {pending ? 'Starting…' : 'Start chat'}
            </Button>
          )}
        </div>
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
