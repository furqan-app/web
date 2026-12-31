# ADR 0087: Local-first visit streak across devices

- **Date:** 2026-12-29
- **Status:** Accepted for issue #743

## Context

The home page needs a visit streak, distinct from assignment-completion streaks, for guests and authenticated users including offline visits and multiple devices.

## Decision

Record unique local-calendar dates of real app visits, including cold entry and return to foreground on every route. Repeated visits on one date count once. A streak ending today counts consecutive dates backwards; a gap resets it to one on the next visit. The date is captured in the device's local timezone at visit time; sync unions dates, never counts two devices for the same date twice. Guest dates merge into the authenticated account on sign-in. Offline visits remain durable and reconcile after reconnect; the locally displayed streak can be provisional until other devices synchronize. Keep this separate from the awrad engine and do not infer reading or completed assignments from visits.

## Constraints

Preserve account isolation and distinguish unknown offline session from actual sign-out. Merge pending guest activity only on explicit authenticated sign-in, and ensure retries and concurrent syncs are idempotent. Preserve offline dates until acknowledged; reconciliation reads must bypass the service worker's default cache. Avoid eager network work on reader routes and preserve smooth rendering. Define and test day rollover while foregrounded, device clock and timezone changes, account switches, duplicate and out-of-order days, and storage failures without inventing visits. Treat retention, deletion with the account, and privacy/data-safety implications as part of implementation review.
