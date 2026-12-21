---
title: Security - remove unused nodemailer and email notification channel
type: chore
date: 2026-12-20
status: implemented
area: observability
issue: 881
---

# Security - remove unused nodemailer and email notification channel

## Summary

Remove `nodemailer` (`6.10.1`), `@types/nodemailer` (`8.0.1`), and the unused `email` notification channel (`app/lib/notifications/channels/email*` and `app/lib/notifications/html.ts`). This eliminates 28 Hostinger vulnerabilities (5 high, 21 moderate, 1 low, 1 unknown) and 22 GitHub Dependabot alerts without altering active `push` or `native_push` (FCM) reminders or requiring any database migration.

## Root Cause / Approach

Production reminders already target only `["push", "native_push"]` (ADR 0076 / `docs/architecture/decisions/observability.md`). The only notification type referencing `"email"` was `"system.test"`, and SMTP delivery required `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` to be configured (otherwise falling back to structured logging). Removing the entire `email` channel follows the same precedent used when the `in_app` channel was retired — when email notifications are needed later, a modern provider/library can be installed fresh.

## Decision Tree / Algorithm

| Surface | Action | Rationale |
|---|---|---|
| `nodemailer`, `@types/nodemailer` | Uninstall | Eliminates 28 Hostinger / 22 Dependabot alerts; zero remaining callers. |
| `app/lib/notifications/channels/email.ts`, `email.test.ts`, `email/{smtp-transport,log-transport,transport}.ts` | Delete | Retires the entire `email` channel cleanly. |
| `app/lib/notifications/html.ts` | Delete | Only imported by `email.ts` and `system.test.renderEmail`; `app/utils/tafsir-formatter.ts` defines its own local `escapeHtml`. |
| `app/constants/notifications.ts` | Edit | Remove `"email"` from `NotificationChannelKey` and `system.test.defaultChannels`; remove `NotificationEmailContent`, `renderEmail`, and `escapeHtml` import. |
| `app/lib/notifications/types.ts`, `dispatch.ts`, `channels/registry.ts`, `deps.ts` | Edit | Remove `emailContent`, `renderEmail` call, `emailTransport`, `hasSmtpConfig`, `cachedEmailTransport`, and `email` registry entry. |
| `app/lib/notifications/dispatch.test.ts`, `resolve-channels.test.ts` | Edit | Replace `"email"` stubs with `"native_push"` to preserve multi-channel fan-out, precedence, and unavailable-channel skip coverage. |
| `.env.example`, `docs/deployment/hostinger.md`, `docs/deployment/cron-notifications.md` | Edit | Remove retired `SMTP_*` and `EMAIL_FROM` documentation. |
| `docs/architecture/decisions/observability.md` | Edit | Record the 2026-12-20 `#881` retirement of `nodemailer` and the `email` channel. |
| `prisma/app/schema.prisma` | Keep unchanged | `NotificationDelivery.channel` is a plain `String` (no migration needed). |
| `app/lib/notifications/types.ts` (`Recipient.email`, `getRecipient`), `repository.ts`, `app/api/cron/reminders/route.ts`, `app/api/notifications/test/route.ts` | Edit | Remove unused `getRecipient` DB query per fired reminder and `Recipient.email` field (keeping `isAllowedInProd(user.email)` allow-list untouched in `test/route.ts`). |

## Verified Test Cases

- `dispatch.test.ts` -> Multi-channel isolation test uses `push` + `native_push` (one failing does not block the other); explicit override + unavailable channel test records skipped `push` when only `native_push` is registered; `system.test` targets `["push", "native_push"]` with locale tap URL.
- `resolve-channels.test.ts` -> Uses `["push", "native_push"]` to verify defaults, explicit override, unavailable channel recorded as `skipped`, and empty array fallback.
- `npm ls nodemailer @types/nodemailer` -> Empty.

## Files to Change

- `package.json`, `package-lock.json` — remove `nodemailer` and `@types/nodemailer` (zero unrelated bumps).
- `app/lib/notifications/channels/email.ts` — delete.
- `app/lib/notifications/channels/email.test.ts` — delete.
- `app/lib/notifications/channels/email/smtp-transport.ts` — delete.
- `app/lib/notifications/channels/email/log-transport.ts` — delete.
- `app/lib/notifications/channels/email/transport.ts` — delete.
- `app/lib/notifications/html.ts` — delete.
- `app/constants/notifications.ts` — drop `"email"`, `NotificationEmailContent`, `renderEmail`, `escapeHtml` import.
- `app/lib/notifications/types.ts` — drop `emailContent`, `NotificationEmailContent` import, `Recipient.email`, and `getRecipient`.
- `app/lib/notifications/repository.ts` — drop `getRecipient`.
- `app/api/cron/reminders/route.ts` — drop `getRecipient` query and `recipient.email` pass-through.
- `app/api/notifications/test/route.ts` — drop `recipient.email` pass-through (keep `isAllowedInProd(user.email)` allow-list).
- `app/lib/notifications/channels/push.test.ts`, `native-push.test.ts` — drop `email: null` from test recipient fixture.
- `app/lib/notifications/dispatch.ts` — drop `emailContent` / `typeDef.renderEmail`.
- `app/lib/notifications/channels/registry.ts` — drop `emailTransport` and `email` entry.
- `app/lib/notifications/deps.ts` — drop SMTP config, cached email transport, and email imports.
- `app/lib/notifications/dispatch.test.ts` — update stubs/assertions to `push` + `native_push`.
- `app/lib/notifications/resolve-channels.test.ts` — update stubs/assertions to `push` + `native_push`.
- `.env.example` — remove SMTP env block.
- `docs/deployment/hostinger.md` — remove SMTP env block.
- `docs/deployment/cron-notifications.md` — remove SMTP section.
- `docs/architecture/decisions/observability.md` — document 2026-12-20 `#881` removal of `nodemailer` and `email` channel.

## Constraints

- Honor `docs/architecture/decisions/observability.md` (ADR 0037 + 2026-10-20 update): grep every caller of the removed channel before deleting the registry entry (completed on `origin/main`).
- Zero changes to `push` or `native_push` (FCM) dispatch behavior.
- No Prisma schema changes or migrations.
- No unrelated dependency bumps in `package-lock.json`.
- Verify with `npx vitest run app/lib/notifications/`, `npm run type-check`, and `npm run lint`.

## What NOT to Do

- Do not replace `nodemailer` with another email library.
- Do not modify `app/utils/tafsir-formatter.ts`'s local `escapeHtml`.
- Do not remove `isAllowedInProd(user.email)` in `app/api/notifications/test/route.ts` (auth allow-list, unrelated to email delivery).
- Do not touch historical `NotificationDelivery` rows with `channel = "email"` (plain `String` column).
- Do not run `npm audit fix` or upgrade unrelated packages in this task.

## Decisions Made

- **Full channel removal over log-only stub:** User confirmed removing the `email` channel completely (matching the `in_app` removal precedent) rather than keeping a dead log-only seam.
- **No new ADR:** Update the existing Notification System section in `docs/architecture/decisions/observability.md` inline (matching the `#792` note style).
- **Step 3b sweep:** Verified on `origin/main` across `app/`, `e2e/`, `prisma/app/schema.prisma`, `.env.example`, and `docs/deployment/` that zero UI/E2E/API callers depend on the `email` channel outside `"system.test"`. Service worker and offline signals are untouched.
