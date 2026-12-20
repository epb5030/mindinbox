# MindInbox

An open-source, self-hosted **brain dump & second-brain** app inspired by MindChuk. Capture fleeting thoughts, links, checklists, and reminders over **SMS, Telegram, WhatsApp, Email, or the Web**, and browse them in a clean **Feed, Board, or Calendar** view.

## Features (Planned & In Progress)

- **Multi-User with Shared Channels:** One self-hosted instance supports multiple users sharing the same SMS number, WhatsApp number, and Telegram bot via verified sender matching, plus unique secret inbound email addresses per user.
- **Frictionless Capture:** SMS (Twilio), Telegram Bot, WhatsApp Cloud API / Twilio, Email forwarding, and an offline-capable Web PWA.
- **Smart Parsing:**
  - Inline `#tags` and `#parent/subtag` hierarchies
  - Custom keyword auto-tagging rules
  - Interactive `- ` checklists with progress counters
  - Natural-language reminders (e.g. *"Remind me tomorrow at 8am to call the dentist"*)
- **Two-Way Reminder Pushback:** Due reminders are sent right back over the channel you prefer (SMS, Telegram, WhatsApp, or Email).
- **Multiple Views:** Switch between **Feed**, **Board (Kanban by tag)**, and **Calendar** views with instant full-text search.

## Tech Stack

- **Monorepo:** TypeScript + npm workspaces
- **Shared (`packages/shared`):** Types & natural-language capture parser (`chrono-node`)
- **Backend (`apps/server`):** Node.js, Hono, Drizzle ORM, SQLite/LibSQL (`@libsql/client`)
- **Frontend (`apps/web`):** React, Vite, Tailwind CSS

## Local Development

```bash
cp .env.example .env
npm install
npm run dev
```

- Web UI: `http://localhost:5173`
- API server: `http://localhost:3001`

### Scripts

- `npm run dev` — Start API server and Vite dev server together
- `npm run build` — Build shared package, server, and web frontend
- `npm run typecheck` — Type-check all workspaces
- `npm test` — Run unit tests
- `npm run db:migrate` — Apply database migrations (also automatic on server start)
- `npm run db:seed` — Load a demo account with sample notes

## Planning, Docs & Wiki

- **Architecture:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Wiki (source in repo, auto-synced to GitHub Wiki):** [docs/wiki/Home.md](./docs/wiki/Home.md) · [API Reference](./docs/wiki/API-Reference.md) · [Roadmap](./docs/wiki/Roadmap.md) · [Channels Setup](./docs/wiki/Channels-Setup.md) · [Development Guide](./docs/wiki/Development-Guide.md)
- **GitHub Tracking:** [Project Board](https://github.com/users/epb5030/projects/2) · [Issues](https://github.com/epb5030/mindinbox/issues) · [Milestones](https://github.com/epb5030/mindinbox/milestones) · [Wiki](https://github.com/epb5030/mindinbox/wiki)

## License

MIT
