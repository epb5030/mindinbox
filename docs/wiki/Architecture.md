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

### Outbound Reminder Pushback
A background worker polls due rows in `reminders` (`status = 'pending' AND remind_at <= now`) and dispatches them via `ChannelAdapter.sendOutbound()`.

- **WhatsApp 24-hour session window:** Meta Cloud API restricts free-form outbound messages outside 24 hours since the user's last inbound message. MindInbox tracks the last inbound WhatsApp timestamp and either sends an approved utility template or automatically falls back to the user's verified Telegram, SMS, or Email channel.

---

## Database Schema

Defined in `apps/server/src/db/schema.ts`:

- `users` — Accounts, hashed passwords, timezone, unique `inbound_email_token`, `preferred_reminder_channel`
- `sessions` — HTTP-only cookie sessions with expiration
- `user_channels` — Verified `(channel, external_sender_id) -> user_id` mappings
- `notes` — Captured text, `source_channel`, `external_message_id` (for idempotency), `checklist_json`, pin/archive flags
- `tags` & `note_tags` — Per-user tags (including nested `parent/subtag`), color, sort order, visibility
- `auto_tag_rules` — Per-user keyword → tag auto-filing rules
- `reminders` — Scheduled reminder text, `remind_at`, `target_channel`, delivery `status`, `sent_at`, `last_error`
