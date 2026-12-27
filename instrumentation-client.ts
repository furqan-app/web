import * as Sentry from "@sentry/nextjs";
import { SENTRY_SHARED_OPTIONS } from "./lib/sentry/shared";

// dsn is unset in dev (.env.local) and only set in Hostinger's build/runtime
// env — the SDK no-ops without it, so this stays silent locally. See ADR 0017.
// `onRouterTransitionStart` is deliberately omitted while tracesSampleRate is 0.
Sentry.init(SENTRY_SHARED_OPTIONS);
