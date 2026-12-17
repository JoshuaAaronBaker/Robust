'use client';

import { Suspense, useState } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';

// `useSearchParams` opts the subtree into client-side rendering, so it must sit
// under a Suspense boundary or the prerender bails out (Next.js CSR bailout).
export default function Login({ provider }: { provider: 'password' | 'microsoft-entra-id' | 'cognito' }) {
  return (
    <Suspense>
      <LoginForm provider={provider} />
    </Suspense>
  );
}

function LoginForm({ provider }: { provider: 'password' | 'microsoft-entra-id' | 'cognito' }) {
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get('callbackUrl') ?? '/';
  const callbackUrl = requested.startsWith('/') && !requested.startsWith('//') ? requested : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    const result = await signIn('credentials', {
      email,
      password,
      redirect: false,
    });
    setLoading(false);
    if (result?.error) {
      setError('Invalid email or password.');
    } else {
      router.push(callbackUrl);
      router.refresh();
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <Brand size="lg" />
          </div>
          {params.get('error') && <p role="alert" className="mb-4 text-sm text-destructive">Sign-in was not completed. Use your invited staff account; contact your administrator if access has not been granted.</p>}
          {provider !== 'password' ? <Button className="w-full" onClick={() => signIn(provider, { callbackUrl })}>{provider === 'cognito' ? 'Staff sign in' : 'Sign in with Microsoft'}</Button> : <form onSubmit={handleSubmit} className="space-y-4">
            <FormField label="Email" htmlFor="email">
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </FormField>
            <FormField label="Password" htmlFor="password" error={error || undefined}>
              <Input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </FormField>
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>}
        </CardContent>
      </Card>
    </main>
  );
}
