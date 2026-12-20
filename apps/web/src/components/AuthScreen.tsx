import { useState, type FormEvent } from 'react';
import type { PublicUser } from '@mindinbox/shared';
import { ApiRequestError, auth } from '../api';
import { Alert, Field, Logo, TextInput, primaryButton } from './ui';

type Mode = 'login' | 'register';

export function AuthScreen({ onSignedIn }: { onSignedIn: (user: PublicUser) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setFields({});
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const { user } =
        mode === 'login'
          ? await auth.login(email, password)
          : await auth.register({
              email,
              password,
              displayName: displayName.trim() || undefined,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            });
      onSignedIn(user);
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setFields(err.fields);
        if (Object.keys(err.fields).length === 0 || err.code !== 'invalid_request') setError(err.message);
      } else {
        setError('Something went wrong.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex items-center gap-3">
          <Logo />
          <div>
            <h1 className="text-base font-semibold tracking-tight">MindInbox</h1>
            <p className="text-xs text-zinc-400">
              {mode === 'login' ? 'Sign in to your inbox' : 'Create your account'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5" noValidate>
          {error && <Alert>{error}</Alert>}
          {mode === 'register' && (
            <Field label="Name" error={fields.displayName} hint="Optional">
              <TextInput value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="name" maxLength={80} />
            </Field>
          )}
          <Field label="Email" error={fields.email}>
            <TextInput
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              autoFocus
            />
          </Field>
          <Field
            label="Password"
            error={fields.password}
            hint={mode === 'register' ? 'At least 8 characters' : undefined}
          >
            <TextInput
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 8 : undefined}
            />
          </Field>
          <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <p className="text-center text-xs text-zinc-400">
          {mode === 'login' ? 'New here? ' : 'Already have an account? '}
          <button
            type="button"
            onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            className="font-medium text-indigo-300 hover:text-indigo-200"
          >
            {mode === 'login' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </div>
    </div>
  );
}
