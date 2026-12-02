'use client';

import Link from 'next/link';
import { useState } from 'react';
import { z } from 'zod';
import { authClient } from '@/lib/auth/client';
import { AuthCard } from '@/components/auth/auth-card';
import { AuthField, FormError } from '@/components/auth/auth-fields';
import { Button } from '@/components/ui/button';

const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter your name'),
    email: z.string().email('Enter a valid email'),
    password: z.string().min(8, 'Use at least 8 characters'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'Passwords do not match',
  });

export default function SignUpPage() {
  const [values, setValues] = useState({ name: '', email: '', password: '', confirm: '' });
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
      const response = await authClient.signUp.email({
        name: values.name,
        email: values.email,
        password: values.password,
      });
      if (response.error) {
        setError(response.error.message ?? 'We could not create your account. Try again.');
        return;
      }
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full load so the server sees the new session cookie
      window.location.assign('/onboarding');
    } catch {
      setError('We could not create your account. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Set up your business"
      description="Create an account to start building your support agent."
      footer={
        <>
          Already have an account?{' '}
          <Link
            className="font-medium text-foreground underline-offset-4 hover:underline"
            href="/sign-in"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-5" onSubmit={submit}>
        <AuthField
          id="name"
          label="Name"
          value={values.name}
          onChange={(name) => setValues({ ...values, name })}
          autoComplete="name"
        />
        <AuthField
          id="email"
          label="Email"
          type="email"
          value={values.email}
          onChange={(email) => setValues({ ...values, email })}
          autoComplete="email"
        />
        <AuthField
          id="password"
          label="Password"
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
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthCard>
  );
}
