# Roadmap & Milestones

All work is tracked via [GitHub Issues](https://github.com/epb5030/mindinbox/issues) and organized into five milestones.

## Phase 1: Core App & Web Capture
*Milestone: [Phase 1: Core App & Web Capture](https://github.com/epb5030/mindinbox/milestone/1)*

- [#1](https://github.com/epb5030/mindinbox/issues/1) — Database migrations & Drizzle ORM setup
- [#2](https://github.com/epb5030/mindinbox/issues/2) — Multi-user authentication & session management
- [#3](https://github.com/epb5030/mindinbox/issues/3) — Notes, tags, checklists & auto-tag rules CRUD API
- [#4](https://github.com/epb5030/mindinbox/issues/4) — Interactive Feed, Board (Kanban) & Calendar views

## Phase 2: Reminders, Telegram & Email
*Milestone: [Phase 2: Reminders, Telegram & Email](https://github.com/epb5030/mindinbox/milestone/2)*

- [#5](https://github.com/epb5030/mindinbox/issues/5) — Unified inbound capture service & shared-channel sender matcher
- [#6](https://github.com/epb5030/mindinbox/issues/6) — Background reminder scheduler & outbound pushback dispatcher
- [#7](https://github.com/epb5030/mindinbox/issues/7) — Telegram Bot channel adapter & `/link` account pairing
- [#8](https://github.com/epb5030/mindinbox/issues/8) — Inbound & outbound Email channel adapter

## Phase 3: SMS & WhatsApp
*Milestone: [Phase 3: SMS & WhatsApp](https://github.com/epb5030/mindinbox/milestone/3)*

- [#9](https://github.com/epb5030/mindinbox/issues/9) — SMS channel adapter (Twilio) & phone OTP verification
- [#10](https://github.com/epb5030/mindinbox/issues/10) — WhatsApp channel adapter & 24h session window fallback

## Phase 4: Polish & Self-Hosting
*Milestone: [Phase 4: Polish & Self-Hosting](https://github.com/epb5030/mindinbox/milestone/4)*

- [#11](https://github.com/epb5030/mindinbox/issues/11) — Media & link attachments support
- [#12](https://github.com/epb5030/mindinbox/issues/12) — PWA offline capture queue & Light/Dark/Ink themes
- [#13](https://github.com/epb5030/mindinbox/issues/13) — Docker, docker-compose & self-hosting deployment guide

## Phase 5: Mobile Apps (Android & iOS)
*Milestone: [Phase 5: Mobile Apps (Android & iOS)](https://github.com/epb5030/mindinbox/milestone/5)*

Native apps built with **Expo (React Native)** in `apps/mobile`, reusing `@mindinbox/shared` for types and the capture parser. Each app connects to the user's own self-hosted server (entered as a URL or paired by QR code).

- [#15](https://github.com/epb5030/mindinbox/issues/15) — Token-based device authentication for mobile clients
- [#16](https://github.com/epb5030/mindinbox/issues/16) — Expo app scaffold & self-hosted server connection
- [#17](https://github.com/epb5030/mindinbox/issues/17) — Mobile quick capture: share sheet, offline queue & parse preview
- [#18](https://github.com/epb5030/mindinbox/issues/18) — Mobile Feed, search, note detail & checklist toggling
- [#19](https://github.com/epb5030/mindinbox/issues/19) — Push notification reminder channel
- [#20](https://github.com/epb5030/mindinbox/issues/20) — Home screen widgets (Android & iOS)
- [#21](https://github.com/epb5030/mindinbox/issues/21) — Mobile release pipeline: EAS builds, store listings & APK downloads

**Dependencies:** #15 builds on #2 (the auth middleware already accepts bearer tokens), #18 on #3, and #19 on #6.
