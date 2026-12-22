import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { REMINDER_CHANNELS, type AutoTagRuleDto, type PublicUser, type ReminderChannel } from '@mindinbox/shared';
import { ApiRequestError, api, auth, rulesApi } from '../api';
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

export function Settings({
  user,
  onUserChange,
  rules,
  onRulesChange,
}: {
  user: PublicUser;
  onUserChange: (user: PublicUser) => void;
  rules: AutoTagRuleDto[];
  onRulesChange: (rules: AutoTagRuleDto[]) => void;
}) {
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

      <RulesSection rules={rules} onRulesChange={onRulesChange} />

      <ChannelsSection user={user} />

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

function RulesSection({ rules, onRulesChange }: { rules: AutoTagRuleDto[]; onRulesChange: (rules: AutoTagRuleDto[]) => void }) {
  const [keyword, setKeyword] = useState('');
  const [tag, setTag] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<Status>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setFields({});
    setStatus(null);
    try {
      const { rule } = await rulesApi.create(keyword, tag);
      onRulesChange([...rules, rule]);
      setKeyword('');
      setTag('');
    } catch (err) {
      if (err instanceof ApiRequestError && Object.keys(err.fields).length) setFields(err.fields);
      else setStatus({ tone: 'error', text: errorText(err) });
    }
  }

  async function remove(id: string) {
    try {
      await rulesApi.remove(id);
      onRulesChange(rules.filter((r) => r.id !== id));
    } catch (err) {
      setStatus({ tone: 'error', text: errorText(err) });
    }
  }

  return (
    <Section title="Auto-tag rules" description="Notes that mention a keyword get its tag automatically when you capture them.">
      {rules.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-lg ring-1 ring-zinc-800">
          {rules.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="text-zinc-200">“{r.keyword}”</span>
              <span className="text-zinc-500">→</span>
              <span className="text-indigo-300">#{r.tag}</span>
              <button type="button" onClick={() => remove(r.id)} className="ml-auto text-xs text-zinc-500 hover:text-rose-400" aria-label={`Delete rule ${r.keyword}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="grid items-start gap-3 sm:grid-cols-[1fr_1fr_auto]" noValidate>
        <Field label="When a note mentions" error={fields.keyword}>
          <TextInput value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="dentist" />
        </Field>
        <Field label="Add the tag" error={fields.tag}>
          <TextInput value={tag} onChange={(e) => setTag(e.target.value)} placeholder="health" />
        </Field>
        <button type="submit" disabled={!keyword.trim() || !tag.trim()} className={`${secondaryButton} sm:mt-6`}>
          Add rule
        </button>
      </form>
      {status && <Alert tone={status.tone}>{status.text}</Alert>}
    </Section>
  );
}

const CHANNEL_INFO: Record<ReminderChannel, { phase: string; how: string }> = {
  email: { phase: '#8', how: 'Send or forward email to your inbound address above.' },
  telegram: { phase: '#7', how: 'Message the bot and send /link to pair your account.' },
  sms: { phase: '#9', how: 'Verify your phone number with a one-time code.' },
  whatsapp: { phase: '#10', how: 'Verify your WhatsApp number.' },
};

function ChannelsSection({ user }: { user: PublicUser }) {
  const [configured, setConfigured] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    api<{ channels: Record<string, boolean> }>('/api/health')
      .then((r) => setConfigured(r.channels))
      .catch(() => setConfigured({}));
  }, []);

  return (
    <Section
      title="Linked channels"
      description="Capture notes and receive reminders from your phone and inbox. Linking accounts arrives with each channel's issue."
    >
      <ul className="divide-y divide-zinc-800 rounded-lg ring-1 ring-zinc-800">
        {REMINDER_CHANNELS.map((ch) => {
          const ready = configured?.[ch];
          return (
            <li key={ch} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
              <span className="w-20 font-medium text-zinc-200">{CHANNEL_LABELS[ch]}</span>
              <span
                className={`rounded-md px-2 py-0.5 text-xs ring-1 ${
                  ready ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/30' : 'bg-zinc-900 text-zinc-500 ring-zinc-800'
                }`}
              >
                {configured === null ? '…' : ready ? 'Available on this server' : 'Not set up on this server'}
              </span>
              <span className="text-xs text-zinc-500">
                {ch === 'email' && user.inboundEmailAddress ? CHANNEL_INFO[ch].how : `${CHANNEL_INFO[ch].how} Coming in ${CHANNEL_INFO[ch].phase}.`}
              </span>
              {user.preferredReminderChannel === ch && <span className="ml-auto text-xs text-indigo-300">Reminders go here</span>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
