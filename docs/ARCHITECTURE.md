# MindInbox Architecture

## Design Goals

1. **Zero-friction capture** from wherever you already type: SMS, Telegram, WhatsApp, Email, or Web.
2. **Multi-user ready, self-host friendly:** A single server instance (and a single set of channel credentials) serves one user, a family, or a small team.
3. **Unified ingestion pipeline:** Every channel normalizes into the exact same `InboundMessage` object before parsing, tagging, storing, and scheduling reminders.

---

## Multi-User Shared-Channel Matching

Instead of provisioning separate phone numbers or bots per user, all users on an instance share the configured channels and are matched by verified sender identity in `user_channels`:

| Channel | Shared Endpoint | How Users Link Their Identity |
| :--- | :--- | :--- |
| **SMS** | One Twilio/Telnyx number (`POST /webhooks/sms`) | User enters phone number in settings → receives 6-digit OTP via SMS → verified `E.164` number maps to `user_id`. |
| **WhatsApp** | One WhatsApp Business number (`POST /webhooks/whatsapp`) | Verified `E.164` phone number or one-time link code sent to the WhatsApp number. |
| **Telegram** | One Telegram Bot (`POST /webhooks/telegram`) | User generates a short-lived code in Web UI and sends `/link <code>` to the bot → `chat_id` maps to `user_id`. |
| **Email** | Wildcard inbound domain (`POST /webhooks/email`) | Each user gets a unique unguessable address like `u_<token>@inbox.yourdomain.com` (rotatable anytime). |

Unmatched senders are politely rejected (or ignored for spam safety) and never written to any user's inbox.

---

## Capture & Reminder Pipeline

```
[SMS / Telegram / WhatsApp / Email / Web]
                  │
                  ▼
     Channel Adapter (verify signature + normalize)
                  │
                  ▼
     User Matcher (resolve sender -> user_id)
                  │
                  ▼
     Message Parser (@mindinbox/shared)
       ├── Extract #tags and #parent/child tags
       ├── Apply user's keyword auto-tag rules
       ├── Parse "- " / "- [ ]" checklist items
       └── Parse natural-language reminder time (chrono-node)
                  │
                  ▼
     Persist Note + Tags + Reminder (SQLite / LibSQL)
                  │
                  ▼
     Optional quick ACK reply on source channel
```

### Outbound Reminder Pushback
A background scheduler polls due reminders (`status = 'pending' AND remind_at <= now`) and dispatches them via the target `ChannelAdapter`:
- Defaults to the channel the reminder was created from (or the user's preferred fallback channel).
- **WhatsApp 24h window note:** Meta's WhatsApp Cloud API restricts free-form outbound messages outside a 24-hour user-initiated session window. If a WhatsApp reminder is due after 24h, MindInbox can either send an approved utility template message or automatically fall back to the user's verified Telegram/SMS/Email channel.

---

## Workspace Layout

- `packages/shared` — Shared TypeScript types and pure capture parser (`tags`, `checklists`, `reminders`).
- `apps/server` — Hono HTTP API, Drizzle ORM database layer, channel adapters, and reminder worker.
- `apps/web` — React + Vite + Tailwind frontend (Feed, Board, Calendar views, Settings & Channel linking).

---

## Implementation Roadmap

1. **Phase 1 — Core App & Web Capture:** Auth (email/password sessions), full Notes/Tags/Checklists CRUD, Feed / Board / Calendar views, full-text search, keyword auto-tag rules.
2. **Phase 2 — Telegram & Email Channels:** Telegram bot webhook + `/link` pairing, inbound email webhook + SMTP outbound reminders, background reminder worker.
3. **Phase 3 — SMS & WhatsApp Channels:** Twilio SMS webhook + OTP verification, WhatsApp Cloud API / Twilio adapter + fallback routing.
4. **Phase 4 — Polish & Self-Hosting:** PWA offline queue, attachments/media storage, Light/Dark/Ink themes, Dockerfile & `docker-compose.yml`.
5. **Phase 5 — Mobile Apps:** Expo (React Native) Android & iOS apps in `apps/mobile`, device-token auth, share-sheet capture with offline queue, push-notification reminders, widgets, and EAS store builds.
