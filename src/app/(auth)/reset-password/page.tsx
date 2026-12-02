'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { z } from 'zod';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from '@/components/auth/auth-card';
import { AuthField, FormError } from '@/components/auth/auth-fields';
import { Button } from '@/components/ui/button';

const schema = z
  .object({ password: z.string().min(8, 'Use at least 8 characters'), confirm: z.string() })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'Passwords do not match',
  });

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}

function ResetPasswordForm() {
  const tokenValue = useSearchParams().get('token');
  const router = useRouter();
  const [values, setValues] = useState({ password: '', confirm: '' });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  if (!tokenValue)
    return (
      <AuthCard
        title="Reset link missing"
        description="This reset link is incomplete or has expired."
        footer={
          <Link
            className="font-medium text-foreground underline-offset-4 hover:underline"
            href="/forgot-password"
          >
            Request a new link
          </Link>
        }
      >
        <p className="text-sm text-muted-foreground">
          Request a new password reset link to continue.
        </p>
      </AuthCard>
    );
  const token = tokenValue;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse(values);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check your password');
      return;
    }
    setError('');
    setPending(true);
    try {
      const response = await authClient.resetPassword({ newPassword: values.password, token });
      if (response.error) {
        setError('This reset link is invalid or has expired. Request a new one.');
        return;
      }
      toast.success('Password updated');
      router.push('/sign-in');
    } catch {
      setError('This reset link is invalid or has expired. Request a new one.');
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthCard
      title="Choose a new password"
      description="Use at least 8 characters for your new password."
      footer={
        <Link
          className="font-medium text-foreground underline-offset-4 hover:underline"
          href="/sign-in"
        >
          Back to sign in
        </Link>
      }
    >
      <form className="space-y-5" onSubmit={submit}>
        <AuthField
          id="password"
          label="New password"
          type="password"
          value={values.password}
          onChange={(password) => setValues({ ...values, password })}
          autoComplete="new-password"
        />
        <AuthField
          id="confirm"
          label="Confirm password"
          type="password"
          value={values.confirm}
          onChange={(confirm) => setValues({ ...values, confirm })}
          autoComplete="new-password"
        />
        <FormError message={error} />
        <Button className="w-full" type="submit" disabled={pending}>
          {pending ? 'Updating…' : 'Update password'}
        </Button>
      </form>
    </AuthCard>
  );
}
