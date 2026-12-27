/**
 * Renders a synchronous parse-time inline `<script>` inside `<body>` without
 * triggering React 19's client-side `<script>` element Console Error.
 *
 * On SSR / full-document loads (including offline SW fallback shells), the
 * HTML parser executes the script immediately during parse, before first paint.
 * On client-side soft navigations, React sees only a hidden `<span>` (never a
 * React `<script>` element), so React 19 logs no error and skips execution
 * (matching browser behavior for innerHTML-inserted scripts).
 *
 * Do NOT replace with `<template>` (inert; never executes at parse time).
 */
const CLOSING_SCRIPT_RE = /<\/script/gi;

export function escapeInlineScript(code: string): string {
  return code.replace(CLOSING_SCRIPT_RE, (match) => `<\\/${match.slice(2)}`);
}

export function InlineScript({ code }: { code: string }) {
  return (
    <span
      hidden
      suppressHydrationWarning
      dangerouslySetInnerHTML={{
        __html: `<script>${escapeInlineScript(code)}</script>`,
      }}
    />
  );
}
