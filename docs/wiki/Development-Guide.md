# Development Guide

## Prerequisites
- Node.js `>= 22` (tested on Node `v26.14.0`)
- npm (workspaces built in)

## Getting Started

```bash
git clone https://github.com/epb5030/mindinbox.git
cd mindinbox
cp .env.example .env
npm install
npm run dev
```

- **Web UI:** `http://localhost:5173`
- **API Server:** `http://localhost:3001` (health check: `GET /api/health`)

## Common Commands

| Command | Description |
| :--- | :--- |
| `npm run dev` | Run server (`tsx watch`) and web (`vite`) concurrently |
| `npm run build` | Build `@mindinbox/shared`, `@mindinbox/server`, and `@mindinbox/web` |
| `npm run typecheck` | Run TypeScript type checking across all workspaces |
| `npm test` | Build and run unit tests (shared + server) |
| `npm run db:migrate` | Apply pending database migrations (also runs automatically on server start) |
| `npm run db:generate` | Generate a new SQL migration after editing `apps/server/src/db/schema.ts` |
| `npm run db:seed` | Reset and seed a demo account (`demo@mindinbox.local` / `mindinbox-demo`) |

## Database & Migrations

- The schema lives in `apps/server/src/db/schema.ts`; generated SQL migrations live in `apps/server/drizzle/` and are committed.
- **Changing the schema:** edit `schema.ts`, run `npm run db:generate`, review the new SQL file, and commit it with the schema change. Never edit a migration that has already been merged.
- **Applying migrations:** the server applies pending migrations at startup, in a single transaction, and refuses to start if one fails. `npm run db:migrate` does the same without starting the server.
- **Full-text search:** `notes_fts` is an SQLite FTS5 table created by the custom migration `0001_notes_fts.sql` and kept in sync by triggers. Query it through `searchNotes()` in `apps/server/src/db/search.ts`. For other hand-written SQL, use `npx drizzle-kit generate --custom --name <name>` in `apps/server`.
- **Local data:** the default database is `apps/server/data/mindinbox.db` (git-ignored). Delete it to start fresh.

## Workflow & Organization Conventions

1. **Issues First:** Every feature or bug corresponds to a GitHub Issue assigned to a Phase milestone and tracked on the GitHub Project board.
2. **Branching:** Create short-lived branches per issue (e.g., `feat/1-db-migrations`, `feat/7-telegram-adapter`) and reference `Closes #<num>` in commit messages or PRs.
3. **Wiki & Docs:** Edit wiki pages under `docs/wiki/` in the repository. When merged to `main`, `.github/workflows/sync-wiki.yml` keeps the GitHub Wiki automatically synchronized.
