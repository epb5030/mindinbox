# API Reference

All endpoints live under `/api` and speak JSON. Types are defined in `packages/shared/src/types.ts` (`NoteDto`, `TagDto`, `ReminderDto`, `AutoTagRuleDto`, `PublicUser`).

## Conventions

- **Authentication:** the web app uses the `mindinbox_session` cookie; other clients send `Authorization: Bearer <token>`. Every route below except `/api/health`, `/api/parse-preview`, `register` and `login` returns `401` when signed out.
- **Errors:** always `{ "error": "Human-readable message", "code": "machine_code", "fields": { "field": "message" } }` (`fields` only for validation errors). Common codes: `invalid_request` (400), `unauthenticated` (401), `csrf_rejected` (403), `not_found` (404), `rate_limited` (429).
- **Privacy:** every resource is scoped to the signed-in user. Another user's IDs return `404`.
- **Dates:** ISO-8601 strings in UTC (e.g. `2026-12-21T07:00:00.000Z`).

## Auth & account

| Method & path | Body | Returns |
| :--- | :--- | :--- |
| `POST /api/auth/register` | `{ email, password, displayName?, timezone? }` | `201 { user }` and sets the cookie |
| `POST /api/auth/login` | `{ email, password }` | `{ user }` and sets the cookie |
| `POST /api/auth/logout` | | `{ ok }` |
| `GET /api/auth/me` | | `{ user }` |
| `PATCH /api/auth/me` | `{ displayName?, timezone?, preferredReminderChannel? }` | `{ user }` |
| `POST /api/auth/password` | `{ currentPassword, newPassword }` | `{ ok }`; signs out other sessions |
| `POST /api/auth/sessions/revoke-others` | | `{ ok }` |
| `POST /api/auth/inbound-email-token/rotate` | | `{ user }` with a new inbound address |

## Notes

| Method & path | Body / query | Returns |
| :--- | :--- | :--- |
| `GET /api/notes` | Query: `q` (full-text, prefix match), `tag` (includes nested tags), `from`/`to` (ISO, on `createdAt`), `archived` (`false` default, `true`, `all`), `pinned` (`true`/`false`), `limit` (1–100, default 50), `cursor` | `{ notes, nextCursor }`, newest first |
| `POST /api/notes` | `{ text, tags? }` | `201 { note }` |
| `GET /api/notes/:id` | | `{ note }` |
| `PATCH /api/notes/:id` | `{ text?, isPinned?, isArchived? }` | `{ note }` |
| `PUT /api/notes/:id/tags` | `{ tags: string[] }` | `{ note }` with exactly these tags |
| `PATCH /api/notes/:id/checklist/:itemId` | `{ checked }` | `{ note, progress: { done, total } }` |
| `DELETE /api/notes/:id` | | `{ ok }`; cancels the note's pending reminders |

**Capture rules** (`POST /api/notes`, and later every channel):
- `#tags` and `#parent/child` tags are read from the text, plus any matching **auto-tag rules**. Parent tags (`work` for `#work/projects`) are created automatically.
- `- item` / `- [x] item` lines become checklist items.
- A first line starting "Remind me …" creates a reminder, read in the user's time zone and sent over their preferred channel.

**Editing text** re-reads the `#tags` in it. Tags added by hand (with `PUT …/tags`) are kept. Reminders are not changed by edits; use the reminders API.

**Checklist items** are identified by line (`item-3` is line 3). Ticking one rewrites that line in the text (`- [x] item`), so text, search and checklist always agree.

## Tags

| Method & path | Body | Returns |
| :--- | :--- | :--- |
| `GET /api/tags` | | `{ tags }` sorted by `sortOrder`, then name. Each has `parent`, `noteCount` (direct) and `totalCount` (including nested tags), counting non-archived notes |
| `POST /api/tags` | `{ name, color? }` | `201 { tag }` (e.g. an empty Board column) |
| `PATCH /api/tags/:id` | `{ color?, sortOrder?, isHidden? }` | `{ tag }` |
| `DELETE /api/tags/:id` | | `{ ok }`; removes it from all notes |

## Auto-tag rules

| Method & path | Body | Returns |
| :--- | :--- | :--- |
| `GET /api/auto-tag-rules` | | `{ rules }` |
| `POST /api/auto-tag-rules` | `{ keyword, tag }` | `201 { rule }` |
| `PATCH /api/auto-tag-rules/:id` | `{ keyword?, tag? }` | `{ rule }` |
| `DELETE /api/auto-tag-rules/:id` | | `{ ok }` |

A rule applies to notes captured after it is created, when the text contains the keyword (any case).

## Reminders

| Method & path | Body / query | Returns |
| :--- | :--- | :--- |
| `GET /api/reminders` | Query: `status` (`upcoming` default = pending, soonest first; `past` = everything else, latest first; `all`), `from`/`to` (ISO, on `remindAt`), `limit` (1–500) | `{ reminders }` |
| `POST /api/reminders` | `{ message, remindAt, targetChannel?, noteId? }` | `201 { reminder }` |
| `PATCH /api/reminders/:id` | `{ message?, remindAt?, targetChannel? }` | `{ reminder }`; a new `remindAt` makes it `pending` again |
| `POST /api/reminders/:id/done` | | `{ reminder }` with status `done` |
| `POST /api/reminders/:id/cancel` | | `{ reminder }` with status `cancelled` |
| `DELETE /api/reminders/:id` | | `{ ok }` |

Statuses: `pending` → `sent` (by the scheduler, #6) or `failed`; `done` and `cancelled` are set by the user.
