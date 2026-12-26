import "./globals.css";
export { sharedMetadata as metadata, sharedViewport as viewport } from "@components/DocumentShell";

/**
 * Pass-through root layout (zero `next-intl` `useLocale()` call — calling
 * `useLocale()` above `[locale]` falls back to `await headers()` under Next 16
 * + `next-intl@4` and silently forces every route in the app to dynamic
 * rendering). `<html>`/`<body>` with real per-locale `lang` and `dir` live in
 * `app/[locale]/layout.tsx` and `app/not-found.tsx` via `DocumentShell`.
 */
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
