import { useMemo, useState, type FormEvent } from 'react';
import { REMINDER_CHANNELS, type PublicUser, type ReminderChannel } from '@mindinbox/shared';
import { ApiRequestError, auth } from '../api';
import { Alert, Field, Select, TextInput, primaryButton, secondaryButton } from './ui';

const CHANNEL_LABELS: Record<ReminderChannel, string> = {
  email: 'Email',
  telegram: 'Telegram',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
};

type Status = { tone: 'error' | 'success'; text: string } | null;

function errorText(err: unknown): string {
  return err instanceof ApiRequestError ? err.message : 'Something went wrong.';
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-5">
      <div>
        <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
        {description && <p className="mt-1 text-xs text-zinc-400">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function Settings({ user, onUserChange }: { user: PublicUser; onUserChange: (user: PublicUser) => void }) {
  const timezones = useMemo(() => {
    const all = Intl.supportedValuesOf('timeZone');
    return all.includes(user.timezone) ? all : [user.timezone, ...all];
  }, [user.timezone]);

  // Profile & reminders
  const [displayName, setDisplayName] = useState(user.displayName);
  const [timezone, setTimezone] = useState(user.timezone);
  const [channel, setChannel] = useState<ReminderChannel>(user.preferredReminderChannel);
  const [profileStatus, setProfileStatus] = useState<Status>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileStatus(null);
    try {
      const { user: updated } = await auth.update({ displayName, timezone, preferredReminderChannel: channel });
      onUserChange(updated);
      setProfileStatus({ tone: 'success', text: 'Settings saved.' });
    } catch (err) {
      setProfileStatus({ tone: 'error', text: errorText(err) });
    } finally {
      setSavingProfile(false);
    }
  }

  // Inbound email
  const [emailStatus, setEmailStatus] = useState<Status>(null);
  async function rotateEmail() {
    if (!confirm('Generate a new inbound address? The current one will stop working immediately.')) return;
    setEmailStatus(null);
    try {
      const { user: updated } = await auth.rotateInboundEmail();
      onUserChange(updated);
      setEmailStatus({ tone: 'success', text: 'New address generated.' });
    } catch (err) {
      setEmailStatus({ tone: 'error', text: errorText(err) });
    }
  }
  async function copyEmail() {
    if (!user.inboundEmailAddress) return;
    await navigator.clipboard.writeText(user.inboundEmailAddress);
    setEmailStatus({ tone: 'success', text: 'Copied to clipboard.' });
  }

  // Security
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordFields, setPasswordFields] = useState<Record<string, string>>({});
  const [securityStatus, setSecurityStatus] = useState<Status>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setSavingPassword(true);
    setSecurityStatus(null);
    setPasswordFields({});
    try {
      await auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setSecurityStatus({ tone: 'success', text: 'Password changed. Other devices have been signed out.' });
    } catch (err) {
      if (err instanceof ApiRequestError && Object.keys(err.fields).length) setPasswordFields(err.fields);
      else setSecurityStatus({ tone: 'error', text: errorText(err) });
    } finally {
      setSavingPassword(false);
    }
  }

  async function revokeOthers() {
    setSecurityStatus(null);
    try {
      await auth.revokeOtherSessions();
      setSecurityStatus({ tone: 'success', text: 'Signed out of all other browsers and devices.' });
    } catch (err) {
      setSecurityStatus({ tone: 'error', text: errorText(err) });
    }
  }

  return (
    <div className="space-y-6">
      <Section title="Profile & reminders" description={`Signed in as ${user.email}`}>
        <form onSubmit={saveProfile} className="space-y-4">
          <Field label="Name">
            <TextInput value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={80} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Time zone" hint="Used to understand reminders like “tomorrow at 8am”.">
              <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Send reminders via" hint="Other channels need linking first (coming soon).">
              <Select value={channel} onChange={(e) => setChannel(e.target.value as ReminderChannel)}>
                {REMINDER_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {CHANNEL_LABELS[ch]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {profileStatus && <Alert tone={profileStatus.tone}>{profileStatus.text}</Alert>}
          <button type="submit" disabled={savingProfile} className={primaryButton}>
            {savingProfile ? 'Saving…' : 'Save settings'}
          </button>
        </form>
      </Section>

      <Section
        title="Inbound email"
        description="Forward or send anything to this secret address and it lands in your inbox. Keep it private."
      >
        {user.inboundEmailAddress ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-zinc-950 px-3 py-2 text-xs text-zinc-200 ring-1 ring-zinc-800">
              {user.inboundEmailAddress}
            </code>
            <button type="button" onClick={copyEmail} className={secondaryButton}>
              Copy
            </button>
            <button type="button" onClick={rotateEmail} className={secondaryButton}>
              Generate new address
            </button>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            Email capture isn’t set up on this server yet (EMAIL_INBOUND_DOMAIN is not configured).
          </p>
        )}
        {emailStatus && <Alert tone={emailStatus.tone}>{emailStatus.text}</Alert>}
      </Section>

      <Section title="Security">
        <form onSubmit={changePassword} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Current password" error={passwordFields.currentPassword}>
              <TextInput
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
              />
            </Field>
            <Field label="New password" error={passwordFields.newPassword} hint="At least 8 characters">
              <TextInput
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={savingPassword || !currentPassword || !newPassword} className={primaryButton}>
              {savingPassword ? 'Changing…' : 'Change password'}
            </button>
            <button type="button" onClick={revokeOthers} className={secondaryButton}>
              Sign out other devices
            </button>
          </div>
        </form>
        {securityStatus && <Alert tone={securityStatus.tone}>{securityStatus.text}</Alert>}
      </Section>
    </div>
  );
}
