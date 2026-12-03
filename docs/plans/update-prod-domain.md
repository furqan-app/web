---
title: Update Production Domain to furqan.athar-group.com
type: chore
date: 2026-12-03
status: ready-to-implement
area: release
---

# Update Production Domain to furqan.athar-group.com

## Summary
Replace all hardcoded production domain references from `furqan.taha7.com` to `furqan.athar-group.com` across `.env.production`, Capacitor/Android shell configuration, app-links logic and unit tests, and the Hostinger deployment runbook (`docs/deployment/hostinger.md`) ahead of cutting a new release for the new Hostinger shared hosting plan.

## Root Cause / Approach
The previous Hostinger plan expired and the app is being redeployed to a new shared hosting plan under `furqan.athar-group.com`. Hardcoded references to `furqan.taha7.com` in build-time env, Capacitor config, Android App Links, and tests must be updated to match the new domain.

## Decision Tree / Algorithm
Simple direct string replacement of `furqan.taha7.com` → `furqan.athar-group.com` in the 8 identified files.

## Verified Test Cases
- `app/lib/shell/app-links.test.ts`: `appLinkTarget("https://furqan.athar-group.com/ar/share/verse/2/255")` returns `"/ar/share/verse/2/255"`.
- `app/components/shell/NativeAppLinkListener.test.tsx`: cold launch and warm app-link listeners handle `https://furqan.athar-group.com/...`.
- `app/components/shell/NativePushTapListener.test.tsx`: push tap navigation resolves against `https://furqan.athar-group.com`.

## Files to Change
- `.env.production` — update `NEXT_PUBLIC_BASE_URL`
- `app/lib/shell/app-links.ts` — update `APP_LINK_HOST`
- `capacitor.config.ts` — update `PROD_HOST`
- `android/app/src/main/AndroidManifest.xml` — update `android:host` in App Links intent-filter
- `app/lib/shell/app-links.test.ts` — update test URLs
- `app/components/shell/NativeAppLinkListener.test.tsx` — update test URLs
- `app/components/shell/NativePushTapListener.test.tsx` — update test origin
- `docs/deployment/hostinger.md` — update target domain, path, env examples, OAuth callback, and cron curl URL

## Constraints
- Keep `app/layout.tsx`'s `metadataBase` (`furqan.app`) and default `VAPID_SUBJECT` / `EMAIL_FROM` (`furqan.app`) untouched unless explicitly changed.
- Do not touch archived plans or historical ADRs.

## What NOT to Do
- Do not modify `android/app/src/main/assets/capacitor.config.json` manually if it is gitignored/generated.

## Decisions Made
- Confirmed all 8 files are the only active references to `furqan.taha7.com` in the codebase.
