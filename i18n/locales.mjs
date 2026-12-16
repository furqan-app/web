// Zero-dependency single source of truth for Furqan locales (ADR 0084).
// Plain ESM so next.config.mjs, app/sw.ts, middleware, TypeScript modules, and
// Vitest can all import it without pulling in next-intl or React.

export const DEFAULT_LOCALE = "ar";

export const LOCALES = ["ar", "en"];

// Languages rendered right-to-left (includes future RTL scripts such as Urdu,
// Persian, and Hebrew so adding them never renders LTR by accident).
export const RTL_LOCALES = ["ar", "ur", "fa", "he"];

export const LOCALE_METADATA = [
  { code: "ar", label: "العربية" },
  { code: "en", label: "English" },
];
