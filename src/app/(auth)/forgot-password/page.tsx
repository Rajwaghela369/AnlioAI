'use client';

import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from '@/components/auth/auth-card';
import { AuthField, FormError } from '@/components/auth/auth-fields';
import { Button } from '@/components/ui/button';

const schema = z.object({ email: z.string().email('Enter a valid email') });

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse({ email });
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check your email');
      return;
    }
    setError('');
    setPending(true);
    try {
      const response = await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (response.error) {
        setError('We could not send that email. Try again.');
        return;
      }
      setSent(true);
    } catch {
      setError('We could not send that email. Try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we’ll send instructions if an account exists."
      footer={
        <Link
          className="font-medium text-foreground underline-offset-4 hover:underline"
          href="/sign-in"
        >
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <p className="rounded-lg bg-muted p-4 text-sm">
          If an account exists, we sent a reset link.
        </p>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          <AuthField
            id="email"
            label="Email"
            type="email"
            value={email}
            onChange={setEmail}
            autoComplete="email"
          />
          <FormError message={error} />
          <Button className="w-full" type="submit" disabled={pending}>
            {pending ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
