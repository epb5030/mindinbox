# MindInbox

**MindInbox** is an open-source, self-hosted "brain dump" and second-brain platform inspired by [MindChuk](https://mindchuk.com). It focuses on zero-friction capture from the messaging apps you already use, paired with clean multi-view organization and two-way reminder pushbacks.

## Core Design Decisions

| Decision | Choice | Rationale |
| :--- | :--- | :--- |
| **Multi-tenancy** | Multi-user with shared channels + verified sender matching | Supports 1 person, a family, or a small team on one server without per-user phone provisioning or carrier billing headaches. |
| **Capture Channels** | SMS (Twilio), Telegram, WhatsApp, Email, Web PWA | Capture from anywhere without opening a heavy app. |
| **Tech Stack** | TypeScript monorepo (Hono + Drizzle/SQLite + React/Vite/Tailwind) | Single language end-to-end, strong webhook ecosystem, `chrono-node` for natural-language dates, simple single-container Docker deployment. |
| **Database** | SQLite / LibSQL (`@libsql/client`) via Drizzle ORM | Zero-config local file by default; easy to scale to remote LibSQL/Turso or swap to PostgreSQL later. |

## MindChuk Feature Parity Matrix

| Feature | Status | Tracking Issue |
| :--- | :--- | :--- |
| Multi-user accounts & sessions | Planned | [#2](https://github.com/epb5030/mindinbox/issues/2) |
| Inline `#tags`, `#parent/subtag` & keyword auto-tags | Parser done · API planned | [#3](https://github.com/epb5030/mindinbox/issues/3) |
| Interactive `- ` checklists with progress counts | Parser done · UI planned | [#3](https://github.com/epb5030/mindinbox/issues/3), [#4](https://github.com/epb5030/mindinbox/issues/4) |
| Natural-language reminder parsing (`Remind me...`) | Parser done · Worker planned | [#6](https://github.com/epb5030/mindinbox/issues/6) |
| Feed, Board (Kanban), and Calendar views | Starter shell · Full UI planned | [#4](https://github.com/epb5030/mindinbox/issues/4) |
| Telegram Bot capture + `/link` pairing | Planned | [#7](https://github.com/epb5030/mindinbox/issues/7) |
| Inbound & Outbound Email | Planned | [#8](https://github.com/epb5030/mindinbox/issues/8) |
| Twilio SMS capture + OTP verification + pushbacks | Planned | [#9](https://github.com/epb5030/mindinbox/issues/9) |
| WhatsApp capture + 24h fallback routing | Planned | [#10](https://github.com/epb5030/mindinbox/issues/10) |
| Media & link attachments | Planned | [#11](https://github.com/epb5030/mindinbox/issues/11) |
| Offline PWA queue + Light/Dark/Ink themes | Planned | [#12](https://github.com/epb5030/mindinbox/issues/12) |
| One-command Docker self-hosting | Planned | [#13](https://github.com/epb5030/mindinbox/issues/13) |

## Quick Navigation

- **[Architecture](Architecture)** — Multi-user shared-channel design, ingestion pipeline, and database schema.
- **[Roadmap & Milestones](Roadmap)** — All 4 phases and linked GitHub Issues.
- **[Channels Setup](Channels-Setup)** — How to configure Telegram, Email, Twilio SMS, and WhatsApp.
- **[Development Guide](Development-Guide)** — Local setup, scripts, and project workflow.
