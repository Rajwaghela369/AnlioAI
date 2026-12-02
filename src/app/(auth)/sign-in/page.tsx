'use client';

import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from '@/components/auth/auth-card';
import { AuthField, FormError } from '@/components/auth/auth-fields';
import { Button } from '@/components/ui/button';

const schema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

export default function SignInPage() {
  const [values, setValues] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const result = schema.safeParse(values);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'Check your details');
      return;
    }
    setError('');
    setPending(true);
    try {
      const response = await authClient.signIn.email(values);
      if (response.error) {
        setError(response.error.message ?? 'We could not sign you in. Try again.');
        return;
      }
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full load so the server sees the new session cookie
      window.location.assign('/onboarding');
    } catch {
      setError('We could not sign you in. Try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthCard
      title="Welcome back"
      description="Sign in to continue setting up your business."
      footer={
        <>
          New to Anlio AI?{' '}
          <Link
            className="font-medium text-foreground underline-offset-4 hover:underline"
            href="/sign-up"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form className="space-y-5" onSubmit={submit}>
        <AuthField
          id="email"
          label="Email"
          type="email"
          value={values.email}
          onChange={(email) => setValues({ ...values, email })}
          autoComplete="email"
        />
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Password</span>
            <Link
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
              href="/forgot-password"
            >
              Forgot password?
            </Link>
          </div>
          <AuthField
            id="password"
            label="Password"
            hideLabel
            type="password"
            value={values.password}
            onChange={(password) => setValues({ ...values, password })}
            autoComplete="current-password"
          />
        </div>
        <FormError message={error} />
        <Button className="w-full" type="submit" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthCard>
  );
}
