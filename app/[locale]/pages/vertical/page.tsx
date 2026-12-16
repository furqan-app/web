// Temporarily gated in `app/middlewares/reader-page-gate-middleware.ts`
// (rewritten to `/{locale}/reader-not-found`) while vertical reading mode is
// paused (Issue #234). Keep this route intact so it can be re-enabled by
// exempting `"vertical"` in `reader-page-gate-middleware.ts`.
import { VerticalQuranPages } from "@/app/components/VerticalQuranPages";

// Bounds Hostinger CDN edge-cache poisoning to a 5-minute window instead of
// Next's default 1-year s-maxage (see ADR 0035).
export const revalidate = 300;

export default async function VerticalReading() {
  return <VerticalQuranPages />;
}

