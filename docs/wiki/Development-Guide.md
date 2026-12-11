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
| `npm test` | Build and run unit tests |

## Workflow & Organization Conventions

1. **Issues First:** Every feature or bug corresponds to a GitHub Issue assigned to a Phase milestone and tracked on the GitHub Project board.
2. **Branching:** Create short-lived branches per issue (e.g., `feat/1-db-migrations`, `feat/7-telegram-adapter`) and reference `Closes #<num>` in commit messages or PRs.
3. **Wiki & Docs:** Edit wiki pages under `docs/wiki/` in the repository. When merged to `main`, `.github/workflows/sync-wiki.yml` keeps the GitHub Wiki automatically synchronized.
