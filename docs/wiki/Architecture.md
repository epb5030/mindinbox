# Architecture

## High-Level Overview

MindInbox is organized as a TypeScript monorepo (`npm workspaces`):

- **`packages/shared`** (`@mindinbox/shared`) — Shared domain types (`InboundMessage`, `OutboundMessage`, `ParsedMessage`, `ChannelType`, `ViewMode`) and the pure capture parser (`#tags`, `#sub/tags`, keyword auto-tag rules, `- ` checklists, and `chrono-node` natural-language reminders).
- **`apps/server`** (`@mindinbox/server`) — Hono HTTP API, Drizzle ORM database layer, pluggable channel adapters (`SMS`, `Telegram`, `WhatsApp`, `Email`), and the background reminder pushback worker.
- **`apps/web`** (`@mindinbox/web`) — React 19 + Vite + Tailwind CSS v4 frontend providing Feed, Board (Kanban), and Calendar views, search, and account/channel settings.

---

## Multi-User Shared-Channel Sender Matching

All users on a MindInbox instance share the server's configured bot/phone channels. Each incoming webhook is resolved to a `user_id` via verified bindings in `user_channels` (or `users.inbound_email_token` for email):

| Channel | Webhook Endpoint | Verification & Matching Flow |
| :--- | :--- | :--- |
| **Telegram** | `POST /webhooks/telegram` | User generates a short-lived code in Web Settings and sends `/link <code>` to the shared bot → binds `chat_id` to `user_id`. |
| **Email** | `POST /webhooks/email` | Each user receives a unique, rotatable address `u_<token>@<EMAIL_INBOUND_DOMAIN>` mapped to `users.inbound_email_token`. |
| **SMS** | `POST /webhooks/sms` | User submits their phone number in Settings → server sends a 6-digit SMS OTP via Twilio → verified E.164 phone maps to `user_id`. |
| **WhatsApp** | `POST /webhooks/whatsapp` | Verified E.164 phone number or one-time link code sent to the shared WhatsApp number. |

Unmatched or unverified senders are rejected safely and never persisted to any inbox.

---

## Ingestion & Reminder Pipeline

```text
[SMS / Telegram / WhatsApp / Email / Web]
                  │
                  ▼
     ChannelAdapter.verifyWebhook() + parseInbound()
                  │
                  ▼
     Sender Matcher (channel + externalSenderId -> user_id)
                  │
                  ▼
     parseCaptureMessage() (@mindinbox/shared)
       ├── Extract #tags and #parent/subtag
       ├── Apply user's auto_tag_rules
       ├── Parse "- " / "- [ ]" checklist items
       └── Extract natural-language reminder (chrono-node)
                  │
                  ▼
     Persist Note + Tags + Reminder (SQLite / LibSQL)
                  │
                  ▼
     Optional concise ACK reply on source channel
```

### Inbound capture service

`ingestMessage(message)` in `apps/server/src/inbound/ingest.ts` is the single entry point for every channel adapter. Adapters verify the provider's signature, turn the payload into an `InboundMessage`, call `ingestMessage` and get back an `IngestResult`:

| Result | When | What the adapter should do |
|---|---|---|
| `saved` | Matched a verified sender and stored a note | Reply with `ack`, e.g. `Saved (#work) · 2 items · Reminder set for tomorrow 8:00 AM` |
| `duplicate` | The same `externalMessageId` was already saved for this user and channel (a webhook retry) | Reply with `ack` (`Already saved`) or stay silent |
| `ignored` | `unknown_sender`, `unverified_sender`, `empty` or `unsupported_channel` | Answer the provider with success so it stops retrying, and send nothing back |

- **Sender matching.** SMS, WhatsApp and Telegram senders are looked up in `user_channels` by `(channel, externalSenderId)`. Only rows with `verified_at` set count. Phone numbers are normalized to E.164 first, so `whatsapp:+1 (555) 010-0000` matches `+15550100000`. Email is matched by the secret `inbound_email_token`, the local part of the address (`<token>@EMAIL_INBOUND_DOMAIN`); a `+suffix` is ignored.
- **Parsing.** Text goes through `parseCaptureMessage` with the user's auto-tag rules and time zone, relative to when the message was **sent** (`receivedAt`), so "tomorrow" means the right day even if delivery was delayed. For email the subject becomes the first line and anything after a `-- ` signature line is dropped. Messages over 20,000 characters are trimmed, and the reply says so.
- **Deduplication.** A unique index on `notes(user_id, source_channel, external_message_id)` makes a retried message a no-op, even when the retries arrive at the same moment.

### Outbound Reminder Pushback
A background worker polls due rows in `reminders` (`status = 'pending' AND remind_at <= now`) and dispatches them via `ChannelAdapter.sendOutbound()`.

- **WhatsApp 24-hour session window:** Meta Cloud API restricts free-form outbound messages outside 24 hours since the user's last inbound message. MindInbox tracks the last inbound WhatsApp timestamp and either sends an approved utility template or automatically falls back to the user's verified Telegram, SMS, or Email channel.

---

## Authentication & Sessions

- **Passwords:** hashed with Node's built-in `crypto.scrypt` and a per-user random salt (`apps/server/src/auth/password.ts`).
- **Sessions:** login creates a random 256-bit token. Only its SHA-256 hash is stored in `sessions`, so a leaked database can't be used to sign in. Sessions last `SESSION_TTL_DAYS` (default 30) and are extended automatically while in use.
- **Web app:** the token is sent as an `HttpOnly`, `SameSite=Lax` cookie (`Secure` when `BASE_URL` is https). Cookie-authenticated writes must come from `BASE_URL` (Origin check), which blocks cross-site request forgery.
- **Native apps & API clients:** send the token as `Authorization: Bearer <token>`. Every route resolves the user through one function, `getCurrentUser()`, so mobile device tokens (#15) plug in there.
- **Protecting routes:** user-scoped routes go behind the `requireAuth` middleware, which returns a JSON `401` (never a redirect). All API errors share one shape: `{ "error": "...", "code": "...", "fields": { ... } }`.
- **Abuse limits:** failed logins and sign-ups are rate limited in memory. `ALLOW_REGISTRATION=false` closes sign-ups once the first account exists.
- **Endpoints:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET`/`PATCH /api/auth/me`, `POST /api/auth/password`, `POST /api/auth/sessions/revoke-others`, `POST /api/auth/inbound-email-token/rotate`.

## Database Schema

Defined in `apps/server/src/db/schema.ts`:

- `users` — Accounts, hashed passwords, timezone, unique `inbound_email_token`, `preferred_reminder_channel`
- `sessions` — HTTP-only cookie sessions with expiration
- `user_channels` — Verified `(channel, external_sender_id) -> user_id` mappings
- `notes` — Captured text, `source_channel`, `external_message_id` (for idempotency), `checklist_json`, pin/archive flags
- `tags` & `note_tags` — Per-user tags (including nested `parent/subtag`), color, sort order, visibility
- `auto_tag_rules` — Per-user keyword → tag auto-filing rules
- `reminders` — Scheduled reminder text, `remind_at`, `target_channel`, delivery `status`, `sent_at`, `last_error`
