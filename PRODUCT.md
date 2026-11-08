# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

- **Primary user (v1):** Pedro — mid-level software developer using the product daily as a single-player personal operating system. Validation in Phase 1 is real personal usage (`>= 25` active days out of the first 30 days), not acquisition metrics.
- **Future target audience (v3+, if commercialized):** Brazilian professionals aged 25–40 with irregular routines who use their phone as the operating system of their life and have previously abandoned fragmented productivity apps due to logging friction.
- **Explicit non-audience:** Teams and enterprises. Collaboration, social feeds, user rankings, and sharing are permanent non-goals for v1.

## Product Purpose

Ritmo is a local-first modular personal assistant that unifies daily briefing, habits, tasks, agenda, gamification, and a voice/text AI assistant in one place. It exists because tracking personal life across four separate apps costs too many taps and too much attention, leading to incomplete data and abandonment.

Success means delivering immediate value upon opening the app before asking the user to input anything, reducing the friction of logging a habit or action to a single tap (`<= 100 ms` local feedback) or a spoken sentence (`<= 6 s` p75 from FAB tap to saved record), and sustaining daily use (`>= 25/30` days, `>= 99.5%` crash-free sessions).

## Positioning

Unlike single-purpose habit trackers or task managers that act as a daily chore list, Ritmo combines **consumption modules** (Daily Briefing, and in Phase 2A News and Sports — immediate value with zero logging effort, the reason to open the app) and **production modules** (Habits, Tasks, Agenda, and in Phase 2B Workouts and Open Finance — cumulative value over time, the reason to stay) on the **same home surface**, backed by deterministic local-first storage (SQLite on native, IndexedDB on web) and idempotent synchronization across devices.

## Operating Context

- **Daily ritual:** Opening the Briefing at the start of the user's logical day (configurable timezone and `dayStartHour`, e.g., `04:00 America/Sao_Paulo`, rather than fixed UTC midnight) to review today's state and mark daily binary habits offline or online.
- **Cross-device continuity (M1):** Native Android app (`/app`, Expo / React Native + `expo-sqlite` + SecureStore) and iPhone PWA (`/web`, React DOM + Vite + Dexie/IndexedDB + Workbox running in Safari and Home Screen on iPhone 16e), converging via a self-hosted Spring Boot / Spring Modulith API (`/api`, PostgreSQL with RLS) on Coolify (`https://ritmo.phsdev.com`).
- **Adversarial & offline conditions:** Must operate seamlessly without network connectivity, preserve uncommitted drafts per tab/account rules, isolate data strictly per `accountId` across login/logout/account switches (ADR-016), and surface synchronization state (`SyncPill`, recovery sheets, read-only upgrade fences) without losing local work or double-granting XP (ADR-017).

## Capabilities and Constraints

- **Confirmed M1 scope:** Account authentication (email + password, opaque web sessions with `HttpOnly`/`Secure` cookies on web, Bearer JWT + refresh in SecureStore on native), resumable onboarding (timezone + logical day-start hour, skippable first daily binary habit), Daily Briefing with greeting, habits list, and basic XP pill, full habit CRUD + accessible ordering + soft deletion with tombstones, password recovery via HTTPS link (`https://ritmo.phsdev.com/password-reset#token=...` / Android App Links `dev.ritmo.app`), and per-installation appearance preferences.
- **Phase 1 subsequent increments (not in M1 cut):** Full Tasks module, Google Calendar Agenda integration, complete gamification surfaces (streaks, protections, levels, achievements), voice/text AI assistant with tool calling, and local scheduled notifications.
- **Hard architectural & code constraints:**
  - All domain writes go through the local store (`AccountStore` / IndexedDB adapter) before UI confirmation; no component calls HTTP directly.
  - No hardcoded UI strings: all copy resides in `src/i18n/pt-BR.ts` (`pt-BR` only in v1).
  - No literal visual values in components: colors, spacing, typography, and radii come exclusively from typed design tokens (`specs/11-design-system.md`).
  - Guilt-free gamification copy: daily XP cap, idempotent ledger, disableable streaks, no punitive messaging on missed days.

## Brand Commitments

- **Working name:** Ritmo (`dev.ritmo.app`, `https://ritmo.phsdev.com`).
- **Language & voice:** Brazilian Portuguese (`pt-BR`), direct, factual, and free of guilt or artificial celebration on retries/refreshes.
- **Binding visual authority (`REQ-DS-000`):** `Protótipos de assistente pessoal/Ritmo-App.dc.html` (`fase=m1` for current M1 capabilities) and `specs/11-design-system.md` (`docs/design/tokens-prototipo-app.json`).
  - **Three selectable appearances × two modes (`claro`/`escuro` + system follow):** `Holograma` (default, teal/cyan accent `#63F5D8` dark / `#0B7A68` light, corner brackets & subtle scanline), `Cockpit` (cyan, corner marks), and `Neo-tokyo` (magenta/pink, subtle glow).
  - **Bundled offline typography:** `Chakra Petch` (body/titles for Holograma & Cockpit), `Space Grotesk` (body/titles for Neo-tokyo), and `JetBrains Mono` (numbers, timestamps, XP, and states).

## Evidence on Hand

- **Authoritative prototype & tokens:** `Protótipos de assistente pessoal/Ritmo-App.dc.html`, `docs/design/tokens-prototipo-app.json`, `docs/design/fidelidade-ritmo-app/criterios-de-qualidade.md`.
- **Canonical specifications & ADRs:** `PRD.md`, `CLAUDE.md`, `specs/00-modelo-de-dados.md` through `specs/14-pwa-primeiro-marco.md`, `docs/adr/0015`–`0022`.
- **Implemented & verified surfaces:**
  - Native app in `/app/src/` (tokens in `app/src/theme/tokens.ts`, UI primitives in `app/src/ui/primitives.tsx`, journey screens in `app/src/features/journey/screens.tsx`).
  - Performance and visual evidence reports in `docs/analises/` and `docs/evidencias/pwa/2026-10-21/`.
- **Explicit absences (do not fabricate):** No customer testimonials, external user metrics, pricing/paywall tiers, or marketing claims exist.

## Product Principles

1. **Give before asking:** The Daily Briefing is the home screen and delivers immediate context before requesting any user input.
2. **Zero-friction local-first truth:** Every interaction commits atomically to local storage first with immediate visual feedback (`<= 100 ms`), never blocking the user on network round-trips.
3. **Explicit state over silent failure:** Offline pending work, sync rejections, identity conflicts, vault unavailability, and read-only build fences are communicated clearly and recoverably without erasing user intent.
4. **Idempotent, guilt-free progression:** XP and habit completions follow deterministic logical days and idempotent ledgers—never duplicating rewards on rapid taps or punishing the user with hostile copy.
5. **Strict fidelity to the committed system:** Every surface implements the `Ritmo-App` token system and accessibility corrections across all six palette combinations (`3 appearances × 2 modes`) rather than inventing ad-hoc styles.

## Accessibility & Inclusion

- **Contrast (`REQ-DS-002`, WCAG 2.2 AA):** Minimum `4.5:1` for all permitted text pairs across all 6 theme/mode combinations (verified minimum `5.25:1` across 192 permitted text pairs) and `>= 3.0:1` (`WCAG 1.4.11`) for interactive borders/indicators (`border.interactive` uses `0.48` text alpha; verified minimum `3.10:1` across 72 border pairs).
- **Touch targets & scaling:** Minimum `44 × 44` logical points for all interactive controls (including the 28pt checkbox and privacy links); layouts and row heights grow gracefully up to `200%` system font scale without clipping or overlapping borders.
- **Screen readers (`Q60=A`):** Full TalkBack (Android) and VoiceOver (iOS Safari / Home Screen) support; dialogs move accessibility focus to the dialog title on open and restore focus to the opener on close/cancel only if that opener still exists and is enabled in the same account/journey. Decorative emojis, scanlines, and corner marks are hidden from assistive technology.
- **Reduced motion (`REQ-DS-006`):** System reduced-motion setting makes all transitions instantaneous and feedback static.
