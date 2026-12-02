import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AuthField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  hideLabel = false,
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  hideLabel?: boolean;
}) {
  return (
    <div className="space-y-2">
      {hideLabel ? null : <Label htmlFor={id}>{label}</Label>}
      <Input
        id={id}
        type={type}
        value={value}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </div>
  );
}

export function FormError({ message }: { message: string }) {
  return message ? (
    <p className="text-sm text-destructive" role="alert">
      {message}
    </p>
  ) : null;
}
