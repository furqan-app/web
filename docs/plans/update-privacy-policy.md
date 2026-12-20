---
title: Update privacy policy copy for Google Play release
type: chore
date: 2026-12-18
status: implemented
area: release
issue: 856
---

# Update privacy policy copy for Google Play release

## Summary
Update the public privacy policy page (`app/[locale]/privacy/page.tsx`) and its Arabic and English translation catalogues (`messages/ar.json`, `messages/en.json`) to align with Google Play's User Data and Data safety requirements before closed testing review: disclose on-device microphone usage for Memorization Mode and both recitation engines (ADR 0080 Tilawa and upcoming ADR 0085 Quran Lab TajweedFormer V4, including its optional opt-in recording sharing and lease renewal), disclose third-party service providers, fix an Arabic mistranslation, update the last-updated date to December 2026, and expand the account/data deletion section.

## Root Cause / Approach
The existing privacy policy was last updated in September 2026, before Memorization Mode (`RECORD_AUDIO` on-device ASR, ADR 0080) was added and before the upcoming TajweedFormer V4 integration (ADR 0085, `#850`). It omits microphone/audio handling, omits naming the limited service providers used to run the app (including Quran Lab), contains a literal Arabic translation (`اشتراكات الدفع` for "push subscriptions", which reads like payment subscriptions), and gives only a brief deletion sentence rather than specifying the app/developer name, step-by-step deletion request instructions, deleted vs. retained data types, and processing timeframe required for Google Play's Delete account URL.

Approach (copy-only static page update):
1. Add a new `s6` entry (`{ title: "s6t", body: "s6b" }`) in `SECTIONS` in `app/[locale]/privacy/page.tsx` for Microphone and Memorization Mode (the `s6` slot is currently unused between `s5` and `s7`).
2. Add `s6t`/`s6b` in `messages/ar.json` and `messages/en.json` explaining:
   - Microphone access is used only in Memorization Mode (recitation tracking and live Tajweed feedback) and never in the background.
   - By default, audio is processed entirely on-device using either Tilawa (`@tilawa/core`) or Quran Lab's TajweedFormer V4 (`@quran-lab/tajweedformer`); Furqan never processes audio on its own servers or stores recitation outputs.
   - Optional speech models and reference packs are downloaded on explicit user intent and cached locally on the device (and TajweedFormer periodically checks a lightweight online license/lease with Quran Lab so offline usage can continue).
   - **Optional recording sharing (Quran Lab):** when using TajweedFormer, the app may ask after a completed session whether you want to voluntarily share recitation recordings with Quran Lab to help improve the model. Sharing is strictly optional (off by default), can be turned off at any time in Settings, and any previously shared recordings can be deleted directly from Settings via Quran Lab's SDK.
3. Update `s1b`, `s3b`, `s5b` to clearly name the limited third-party service providers (Google Sign-In, Firebase Cloud Messaging for native push notifications, Sentry for crash diagnostics).
4. Fix the Arabic wording in `messages/ar.json` `privacy.s3b` from `اشتراكات الدفع` to `اشتراكات الإشعارات`.
5. Update `updated` to `December 2026` / `ديسمبر ٢٠٢٦`.
6. Expand `s7b` (Deletion) in both locales to name the app and developer (`Furqan` / `فرقان`, `Athr Group`), list clear steps to request deletion via `SUPPORT_EMAIL`, enumerate deleted data (account profile, word/verse marks and comments, reading plans and progress, notification preferences/tokens, mushaf sharing grants), note that no account data is retained after deletion (except anonymous/ephemeral backups/crash logs until routine expiry), and state a clear processing window (within 30 days / خلال ٣٠ يومًا).
7. Keep `SUPPORT_EMAIL` as `taha.mohamed4213@gmail.com` for now (matches Google Play Store settings; confirmed by user).

## Decision Tree / Algorithm
Not applicable — static copy update with no branching logic.

## Verified Test Cases
- Both `/ar/privacy` and `/en/privacy` render every section key (`title`, `updated`, `intro`, `s1t/s1b`–`s8t/s8b`) without `MISSING_MESSAGE` or `FORMATTING_ERROR`.
- `s8b` preserves the `{email}` ICU placeholder interpolated via `getTranslations("privacy")`.
- Key parity: `Object.keys(ar.privacy)` equals `Object.keys(en.privacy)` with no empty strings.

## Files to Change
- `app/[locale]/privacy/page.tsx` — insert `{ title: "s6t", body: "s6b" }` into `SECTIONS`.
- `messages/ar.json` — update `privacy.updated`, `s1b`, `s3b`, `s5b`, `s7b`, and add `s6t`/`s6b`.
- `messages/en.json` — update `privacy.updated`, `s1b`, `s3b`, `s5b`, `s7b`, and add `s6t`/`s6b`.

## Constraints
- Call `setRequestLocale(locale)` before `getTranslations("privacy")` (already present in `app/[locale]/privacy/page.tsx`).
- Keep `SUPPORT_EMAIL` aligned with Google Play Console Store settings (`taha.mohamed4213@gmail.com`).
- Preserve `{email}` placeholder in `s8b` in both locales and use Arabic-Indic numerals in Arabic copy (`٢٠٢٦`, `٣٠`) per `docs/standards/i18n.md`.
- Do not add inline locale ternaries; all user-visible text stays in `messages/{locale}.json`.
- Zero new runtime logic: unit test exemption applies unless a lightweight key-parity check is added; run `npm run lint`, `npx tsc --noEmit`, and `npx vitest run app/__tests__/locales-consistency.test.ts` plus verify rendered `/ar/privacy` and `/en/privacy` pages (or JSON key parity) with no missing keys.

## What NOT to Do
- Do NOT implement an in-app account deletion API or UI in this task — that is a separate follow-up task requiring DB/auth changes and is explicitly out of scope here.
- Do NOT change `SUPPORT_EMAIL` (user chose to keep `taha.mohamed4213@gmail.com` for now).
- Do NOT hand-edit `docs/plans/INDEX.md` — regenerate it with `.claude/skills/scripts/gen-plans-index.sh`.

## Decisions Made
- **Scope**: Copy-only update now to unblock Play Store review quickly; in-app account deletion flow deferred to a separate follow-up task.
- **Contact email**: Keep `taha.mohamed4213@gmail.com` temporarily until a custom domain support mailbox is created.
- **ADR check**: No new architectural decision introduced; microphone processing details come directly from ADR 0080 (Tilawa) and ADR 0085 (TajweedFormer V4, `#850`).
- **Play Console Data safety note**: When `#850` actually ships in the uploaded Android bundle/web deployment, update Google Play's Data safety questionnaire to declare optional `Audio → Voice or sound recordings` (shared with Quran Lab only when the user opts in). Keep the current Data safety form matching the currently deployed build until then.
- **Sweep check (3b)**: `grep` across `e2e/` and `app/` unit/spec files found no existing tests asserting on `/privacy` copy. Route is a static public document with no service-worker `/api/*` reads or `useSession()` dependency.
