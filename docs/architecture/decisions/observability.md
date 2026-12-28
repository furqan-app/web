# Observability — Decisions

Active decisions for observability — Sentry, Slack relay, fq-logger, notifications. Part of `docs/architecture/decisions/`; always-loaded index is [`../DECISIONS.md`](../DECISIONS.md).

---

## Error Tracking

**Status:** active

**Decision:** Sentry (`@sentry/nextjs` v11) captures production errors only — no performance tracing (`tracesSampleRate: 0`), no session replay. Gating is by DSN presence, not `NODE_ENV`: `Sentry.init(SENTRY_SHARED_OPTIONS)` runs unconditionally in `instrumentation-client.ts`/`sentry.server.config.ts`/`sentry.edge.config.ts` using a shared config (`lib/sentry/shared.ts`), and the SDK no-ops when the DSN is unset. The var is left empty in `.env.local`/`.env.example` and set only in Hostinger's build/runtime env panel, so dev and local builds stay silent by default. Because v11's unset `dataCollection` defaults are permissive, `lib/sentry/shared.ts` enumerates every `BrowserOptions["dataCollection"]` key exhaustively — disabling `userInfo`, `cookies`, `httpBodies` (`[]`), `urlQueryParams`, `databaseQueryData`, `queues`, `stackFrameVariables`, `httpHeaders`, `graphQL`, `genAI`, and `mcp`, and keeping only `frameContextLines: 5` (source code context). `withSentryConfig` is imported from `@sentry/nextjs/config`, sets `suppressOnRouterTransitionStartWarning: true`, and enables error-only top-level `bundleSizeOptimizations` flags (`excludeDebugStatements`, `excludeTracing`, `excludeReplayShadowDom`, `excludeReplayIframe`, `excludeReplayWorker`). Server/Route Handler/Server Component errors are captured automatically via `instrumentation.ts`'s `onRequestError = Sentry.captureRequestError` hook — no per-route code changes. Client render errors are captured via `app/[locale]/error.tsx` (nested inside the locale layout, so `Nav`/`NextIntlClientProvider`/theme stay mounted — not bare `app/error.tsx`, which would sit outside them) and `app/global-error.tsx` (root-layout-crashing last resort; replaces `app/layout.tsx` and `DocumentShell` entirely, so it uses plain inline-safe CSS instead of theme tokens, since the theme flash-prevention script never runs there). Both call `Sentry.captureException` before rendering their fallback. See [ADR 0017](../adr/0017-sentry-error-tracking.md).

**Constraints:**
- Do not add `NODE_ENV` branching around `Sentry.init()` — DSN presence is the only gate; keeping it that way means dev/prod behavior is controlled entirely by which env file sets the var, with no code to keep in sync.
- Never omit or relax `dataCollection` in `@sentry/nextjs` v11 — keep the exhaustive typed object in `lib/sentry/shared.ts` (`httpBodies: []`, not `false`; `ExhaustiveDataCollection` fails `type-check` if a future SDK release introduces a new category) across client, server, and edge configs unless ADR 0017 is revisited.
- Never commit a real `NEXT_PUBLIC_SENTRY_DSN` to `.env.production` or `.env.example` — both are checked in; only Hostinger's panel should hold the real value.
- Client initialization lives in `instrumentation-client.ts` (Next.js 16 convention, replacing `sentry.client.config.ts`). Do not export `onRouterTransitionStart` while `tracesSampleRate: 0`; keep `suppressOnRouterTransitionStartWarning: true` in `next.config.mjs`.
- `instrumentation.ts` runs automatically in Next.js 15+/16 (`experimental.instrumentationHook` was removed in Next.js 16 and must not be re-added to `next.config.mjs`).
- Import `withSentryConfig` from `@sentry/nextjs/config` (v11 requirement) — never from `@sentry/nextjs`.
- `SENTRY_AUTH_TOKEN`/`SENTRY_ORG`/`SENTRY_PROJECT` are build-time-only, read inside `next.config.mjs`'s `withSentryConfig` call for source-map upload — never expose them as `NEXT_PUBLIC_*` or reference them from client code.
- If performance tracing or session replay is added later, revisit ADR 0017 rather than silently bumping `tracesSampleRate`, disabling `bundleSizeOptimizations.excludeTracing`, or adding `replayIntegration()` — both were deliberately scoped out (cost, bundle weight, and replay's privacy surface against the sign-in/marks flows).

---

## Sentry-to-Slack Alerting

**Status:** active

**Decision:** Sentry's native Slack alert-rule action requires a paid (Team+) plan; the app is on the free Developer plan. Instead, a self-hosted relay endpoint (`app/api/webhooks/sentry/route.ts`) receives Sentry's Internal Integration webhook for triggered alert-rule events, verifies its signature, and forwards a formatted message to a Slack Incoming Webhook. See [ADR 0018](../adr/0018-sentry-slack-relay-webhook.md).

**Constraints:**
- Only the `event_alert` resource is relayed to Slack; other `sentry-hook-resource` values (e.g. `installation`) are acknowledged with `200` and dropped, not forwarded or rejected.
- The route must verify `sentry-hook-signature` (HMAC-SHA256 of the raw body using `SENTRY_WEBHOOK_SECRET`) before doing anything else — this is a public, unauthenticated-by-user endpoint.
- A failed Slack post must `throw`, not be swallowed — it needs to propagate to `instrumentation.ts`'s `onRequestError` (ADR 0017) so it's captured by Sentry itself and shows as a failed delivery in Sentry's own integration dashboard.
- `SENTRY_WEBHOOK_SECRET` and `SLACK_WEBHOOK_URL` are Hostinger-panel-only env vars, never committed with real values, mirroring the pattern from the Error Tracking decision above.
- If the org ever upgrades to Sentry Team+, this relay can be retired in favor of Sentry's native Slack action — revisit ADR 0018 rather than running both in parallel.

---

## Agent Slack Escalation (fq-ask-human)

**Status:** active

**Decision:** The `fq-ask-human` skill lets a blocked agent post a numbered question to Slack and block on a threaded human answer. It runs entirely on the developer's machine: `scripts/ask-human.mjs` (Node, global `fetch`) reads a dedicated bot token from a gitignored `.env.ask-human` at the repo root, calls `chat.postMessage`, then polls `conversations.replies` (backoff 5s → 30s cap) until a human reply or the caller's timeout, and prints one JSON result line. Invoked identically from any agent surface as `node scripts/ask-human.mjs <payload.json>`. See [ADR 0064](../adr/0064-agent-slack-escalation.md).

**Constraints:**
- No route is added to the deployed app, and no Slack Events API / socket-mode / inbound listener is introduced — agent-decision traffic must never pass through production runtime. This is a separate concern from ADR 0018's `app/api/webhooks/sentry/route.ts`, which is public only because Sentry is external.
- The token is `FQ_ASK_HUMAN_SLACK_BOT_TOKEN` in `.env.ask-human` (matched by the existing `.env*` gitignore rule) — never `SLACK_WEBHOOK_URL`, never `.env.local` (which Next.js loads into the app), never Hostinger's env panel. The script never fetches, generates, or echoes it.
- Every escalation carries an explicit terminal state: a caller-supplied `default` to apply on timeout, or an explicit `halt`. An agent that blocks forever on a Slack reply is worse than one that guesses.
- A missing token (`path:"no-token"`) and a hard Slack failure (`path:"error"` — bad token, channel not found, bot not in channel, repeated 5xx/network) are handled identically by the caller: surface the question in the terminal and halt (or apply `default` if `onTimeout:"default"`). The script never silently proceeds as if unanswered.
- A human reply that is a bare number selects that option; any other reply is returned as `path:"answered-freeform"` with the text — a first-class outcome the caller must handle, not an error to reprompt.
- The caller contract (payload + result schema, Slack app setup) lives in [`docs/workflow/ask-human.md`](../../workflow/ask-human.md), registered in `docs/workflow/INDEX.md`.

---

## Structured Logging (fq-logger)

**Status:** active

**Decision:** `lib/fq-logger/` wraps `pino` for structured, leveled, request-correlated server-side logs (stdout only — JSON in prod, `pino-pretty` in dev; no hosted log vendor). It has two separate entry points rather than one runtime-branching module: `@/lib/fq-logger` (Node — API routes, Server Actions, NextAuth callbacks) and `@/lib/fq-logger/edge` (console shim still used by `proxy.ts`/`auth-middleware.ts` to keep `pino`/`pino-pretty` out of the proxy bundle after the Next 16 `proxy.ts` migration in `#761`), both exposing the identical 6-level API (`trace/debug/info/warn/error/fatal` + `.child()`). `logger.error()` both emits the structured log line and calls `Sentry.captureException`, amending [ADR 0017](../adr/0017-sentry-error-tracking.md)'s "Sentry = exceptions only" scope — see [ADR 0052](../adr/0052-fq-logger-sentry-integration.md). A generated `x-request-id` is set by a `withRequestId` middleware wrapper (first in `proxy.ts`'s pipe) and forwarded on request headers the same way `auth-middleware.ts` already forwards the `user` header; Node call sites obtain a request-scoped child logger via `getLogger()` (reads the header via `next/headers`). A fixed key list (`email`, `password`, `token`, `accessToken`, `refreshToken`, `authorization`, `cookie`, `secret`) is redacted before either the log line or the Sentry `extra` payload is emitted.

**Constraints:**
- Client-side code (e.g. `app/utils/storage.ts`'s `console.warn` calls) is out of scope — fq-logger is server-only; do not import it from client components. This also covers `app/server/actions/**` — despite the directory name, those files have no `"use server"` directive, call `fetch()` with relative paths, and are invoked from `useQuery` hooks in client components, so they run in the browser, not on the server.
- Never import `@/lib/fq-logger` (the Node/pino entry) from `proxy.ts`, `auth-middleware.ts`, or anything reachable from them — keep `@/lib/fq-logger/edge` there so `pino`/`pino-pretty` stay out of the proxy bundle.
- Do not pass `pino-pretty` via pino's `transport` option — that spawns a worker thread that resolves the target module from disk, which fails inside Next's webpack-bundled Route Handlers (`unable to determine transport target for "pino-pretty"`). `lib/fq-logger/node.ts` instead passes a `PinoPretty(...)` stream directly as pino's second constructor argument, which works bundled.
- Reserve `.error()` for true dead-ends — an error caught and NOT rethrown. Anywhere an error is caught only to rethrow, or is left to propagate to `instrumentation.ts`'s `onRequestError` (which already reports it to Sentry per ADR 0017), do not also call `.error()` on it — that double-reports the same failure to Sentry. Use `.warn()` there instead (log line only, no Sentry call). This also means every `.error()` call consumes Sentry's free-tier event quota (ADR 0018's context) beyond just uncaught exceptions, so it should stay reserved for genuine, non-propagating failures.
- Any new sensitive field logged anywhere (auth, sessions, mushaf codes) must be added to `lib/fq-logger/redact.ts`'s key list, not redacted ad hoc at the call site. `redact()` special-cases `Error` instances (extracting `name`/`message`/`stack`) since `Object.entries()` on an `Error` returns nothing — its properties are non-enumerable.
- Do not call `getLogger()` outside a request context (e.g. build-time scripts) — it depends on `headers()`, which throws outside Server Components/Actions/Route Handlers.

---

## Notification System

**Status:** active

**Decision:** Base notification system (`push`, `native_push` — `email` and `in_app` retired) built as plain-function modules under `app/lib/notifications/`, mirroring `app/lib/plans/`'s no-class style. `dispatch.ts` (`dispatchNotification`) orchestrates: resolves the notification type from a typed registry (`NOTIFICATION_TYPES` in `app/constants/notifications.ts`, same pattern as `PLAN_TEMPLATES`), resolves channels via the pure `resolveChannels` (explicit request → type default → `available`, unavailable channels recorded `skipped` not dropped), persists a `Notification` + per-channel `NotificationDelivery` rows, then calls each channel (`push`/`native_push`, `app/lib/notifications/channels/`) via `Promise.allSettled` — one failing channel never blocks the others. Reminders (`ScheduledNotification` rows) are polled by a secret-guarded cron Route Handler (`app/api/cron/reminders/route.ts`), not a queue/worker — no Redis exists in this stack. See [ADR 0037](../adr/0037-notification-dispatch-and-channels.md).

**Rationale:** Greenfield feature needing extensibility (new channels, new event types) without a class/DI framework. See ADR 0037 for the queue-vs-cron-poll tradeoff.

**Constraints:**
- `NotificationChannel` implementations must never throw — `send()` returns `{status: "failed", error}` instead; `dispatch.ts` depends only on the narrow `NotificationStore`/`ChannelRegistry` interfaces, never on Prisma or a channel SDK directly.
- Adding a notification type is a new `NOTIFICATION_TYPES` entry only; adding a channel is a new file under `channels/` + one `registry.ts` line. Never edit `dispatch.ts` for either.
- No user notification-preference table exists yet (deliberately deferred) — `resolveChannels(typeDef, requested, available)` is the reserved seam: a prefs lookup becomes one more input there, never a change to `dispatch.ts`.
- `Notification`/`NotificationDelivery`/`PushSubscription`/`ScheduledNotification` live in `prisma/app/schema.prisma` (appPrisma) with scalar `user_id` only — no relation to `User` (ADR 0008).
- `PushSubscription.endpoint_hash` (sha256 of the raw endpoint) is the unique key, not the endpoint itself — raw Web Push endpoints can exceed MySQL's practical index length.
- `app/api/cron/reminders/route.ts` is deliberately excluded from the `auth-middleware` protected-routes matcher (machine-called, guarded by `x-cron-secret` timing-safe compare instead — mirrors the Sentry webhook relay, ADR 0018). Do not add session auth to it.
- Reminders have no per-user timezone source (no `User.timezone` column) — `ScheduledNotification.timezone` is captured from the client (`Intl.DateTimeFormat().resolvedOptions().timeZone`) at enqueue time. Rendered notification locale defaults to `ar` (i18n decision) when no per-user locale is available (e.g. cron-triggered sends).
- `app/lib/notifications/render-context.ts` reads `messages/<locale>.json` directly (not next-intl's `getTranslations`) because the cron path has no request-scoped `headers()`/RSC context.
- The daily wird reminder supports up to `MAX_GENERAL_WIRD_REMINDERS` (3) general reminder rows per user, dedupe-keyed `plans.daily_reminder:<userId>:slot:<1-3>`, plus one dedicated reminder per active plan the user chooses to bind, dedupe-keyed `plans.daily_reminder:<userId>:plan:<planId>` (D1, revised — superseded the original single-row-per-user model). A plan bound to a dedicated reminder must be excluded from every general reminder's aggregate; `resolveGeneralWirdDispatch` and `resolveDedicatedWirdDispatch` enforce this split. Never create a reminder row with a dedupe key outside these two shapes. Each row still advances daily via `nextOccurrence`.
- A migration that rewrites `ScheduledNotification.dedupe_key` values must guard against a row already existing at the target key (e.g. a `NOT EXISTS`/`LEFT JOIN` check) — application code may already have created the new-shaped row on a given database before the migration runs there.
- Notification payloads must contain language-neutral structured data (`pendingCount`, `primary` range, `targetPage`, `targetUrlKind`), never pre-rendered localized sentences (D2). `app/api/notifications/route.ts` re-renders stored notifications at READ time using the reader's live session locale; storing formatted sentences pins notifications permanently to the writer's locale.
- Cron notification rendering must use `tPlural` with a complete 6-category plural object (`zero`, `one`, `two`, `few`, `many`, `other`) evaluated via `Intl.PluralRules` for count-bearing strings. `next-intl` is unavailable outside HTTP request scope, and plain count interpolation violates Arabic grammar.
- The completion skip guard (D3) must evaluate completion against the user's local calendar day derived from the reminder's IANA `timezone`, never from UTC. When today's wird is complete, the runner skips dispatch and advances to tomorrow; skipped rows must never be marked `failed` or logged as errors.
- Deep link URLs (D4) must route directly to the specific mushaf page (`/<locale>/pages/<targetPage>`) when exactly one assignment is pending, or fall back to `/<locale>/plans` when multiple assignments are pending. Target paths must be synthesized dynamically from structured payload data and the reader's current locale at render time.
- The client must send its freshly resolved `Intl.DateTimeFormat().resolvedOptions().timeZone` on every reminder mutation (D5). Stored timezones are strictly display fallbacks; reusing them on save pins travelling users to their old timezone.
- Reminder time selection must use a 15-minute stepped combobox primitive (`components/ui/time-combobox.tsx`), never raw `<input type="time">` (D6).
- Daily wird reminder dispatches target `["push", "native_push"]` as of 2026-10-20 (#792, ADR 0076; the original D7 was `["push"]`-only) — fan-out: each subscribed channel delivers independently, web-only users see zero change because `native_push` records a `no_token` skip. The in-app notification surface (bell, feed UI, `in_app` channel and its store methods/routes) was removed entirely as a deliberate product decision; a user without push permission granted receives no reminder, with no in-app fallback. As of 2026-12-20 (#881), the `email` channel, `nodemailer` / `@types/nodemailer`, `SMTP_*`/`EMAIL_FROM` env vars, `renderEmail`, and `app/lib/notifications/html.ts` were also removed completely (zero production usage — only `system.test` targeted `email`, and removing `nodemailer` clears 28 Hostinger / 22 Dependabot alerts); active channels are `push` and `native_push` only. Removing a channel from the registry requires grepping for every caller of its store methods and UI, not just deleting the registry entry.
- `ScheduledNotification.locale` nullable column stores the user's active UI locale (`ar` | `en`) at enqueue time (D8), ensuring cron push dispatches target the user's language without hardcoded fallbacks.
- Transient errors in cron during resolver execution must never mark a recurring reminder `status: "failed"`. The runner must record `last_error`, log the failure, increment the batch failure count, and reschedule the row to its `nextOccurrence` with `status: "pending"`; terminal failures silently kill reminders for that user.
- Reminder concurrency must protect active worker leases and user mutations: `upsertScheduledReminder` must preserve existing `claim_id` and `locked_at` when an active lease exists to prevent concurrent double-claiming, and `rescheduleReminder` must apply optimistic concurrency (`where: { id, updated_at: expectedUpdatedAt }`) to release worker leases without overwriting schedules saved by the user mid-flight.
- **Weekly reminder recurrence (2026-09-13, #628, ADR 0070):** `ScheduledNotification.recurrence` accepts `"weekly"` alongside `"daily"`; `nextOccurrence`'s weekly branch advances by seven sequential DST-corrected single-day steps (reusing `advanceOneDay`, never a new date-math primitive) rather than tracking the target weekday itself — advancing by exactly 7 calendar days preserves it indefinitely. `app/api/cron/reminders/route.ts`'s three reschedule branches (skip-guard, resolver-failure, dispatch-success) must treat `"weekly"` exactly like `"daily"` (reschedule, never `completeReminder`/`failReminder`) — before this decision only `"daily"` rescheduled and every other recurrence value was terminally completed/failed on its first fire, which would have silently killed every weekly reminder after one send. `ScheduledNotification.weekday Int?` (0–6) is a new first-class column — the same class of scheduling metadata as the existing `timezone`/`locale` columns, not `payload` JSON, which stays reserved for notification *content* (D2). A dedicated (per-plan) reminder's `weekday` is derived from the plan's `CustomWirdDefinition.cadence.weekday` and mirrored onto the row at upsert time, never independently user-edited; a general reminder slot has no parent plan, so its `weekday` column is the row's own user-set value.

---

## Native Push (FCM, Capacitor Android)

**Status:** active

**Decision (2026-10-20, #792):** Wird reminders inside the Capacitor Android shell deliver through the existing cron via FCM. The `native_push` channel's pluggable sender is FCM HTTP v1 called with `google-auth-library`'s service-account JWT (scope `https://www.googleapis.com/auth/firebase.messaging`, dynamically imported server-side only — same pattern as native sign-in's ID-token verification, ADR 0075). Credentials (`FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_JSON`) live only in Hostinger's env panel. The sender emits a `notification` + `data` (`url`, stringified `notificationId`) hybrid payload: the tray shows it natively when the app is killed, and the tap data drives deep navigation. Android only — until Apple credentials exist, `apns` token rows skip with an explicit reason, never fail. Client-side, the shell registers the FCM token via `@capacitor/push-notifications` after `requestPermissions()` from the toggle gesture, POSTs it to `POST /api/notifications/device-tokens` on the token event (re-registration on toggle mount covers FCM token rotation; upsert is hash-idempotent), and DELETEs it on toggle-off. FCM `UNREGISTERED` sender responses delete the token row. Notification-tap deep links validate `data.url` with `app-links.ts`' `isSafeLocalePath` and respect the D4 target rules. See [ADR 0076](../adr/0076-native-push-fcm-capacitor-android.md).

**Constraints:**
- Reminder engine code (`dispatch.ts`, resolvers, cron reschedule branches) stays untouched — channels for a type are configuration, never logic edits.
- The sender never receives, logs, or stores the raw FCM service account private key anywhere but in memory; no credential value is committed or `NEXT_PUBLIC_*`.
- Fire-time offline = missed that day; the row advances to `nextOccurrence` regardless of delivery outcome. Never build a catch-up queue implicitly.
- Delivery precision is cron-granularity (~5-min window), never advertised as exact-to-the-minute.
- Web-only behavior is unchanged: an empty `DeviceToken` table produces `native_push` `skipped/no_token` delivery rows only.
- Local-scheduled notifications (offline fallback) are explicitly deferred future work — separate path with both-side suppression, not a silent second dispatch.
