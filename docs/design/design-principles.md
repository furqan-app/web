# Design Principles

Aesthetic direction and UI sensibility for Furqan. Load this alongside `docs/standards/styling.md` for any UI or component task.

This is the canonical source. `DESIGN.md` at repo root is a hand-maintained token summary — update it when you change tokens here.

The derivation behind the depth, atmosphere and screen-size rules — how they were measured, per theme and per band — is in [`design-language.md`](design-language.md), a historical spec from the reader lab. **This file is the canon.** Where the two disagree (the two-accent gold/emerald grammar, the chip type step, "stacks of cards"), this file wins and the spec is stale.

**Before any UI work, read [Information hierarchy](#information-hierarchy), [Approved patterns](#approved-patterns) and the [Taste ledger](#taste-ledger), and look at the reference screenshots in [`reference/`](reference/).** They are the user's approved direction in concrete form; the general rules alone have repeatedly produced work the user rejected.

---

## Character

Furqan is a **manuscript under a reading lamp**. Not a document viewer, not a dashboard, not a reading app with a dark mode. The interface makes a printed page feel present — lit, seated on a surface, surrounded by quiet — and then gets out of the way.

**The page is the thing; chrome is the room around it. When the two compete, the room loses.** Nearly every rule below is a consequence of that sentence.

---

## Accent colour usage

**Unified Emerald Accent.** All accents across Furqan — identity, live states, category overlines, badges, geometric rosette medallions, and manuscript ornaments — are unified in emerald green (`--primary` and calibrated semantic scales). Legacy gold tokens (`--gold`, `--gold-muted`) have been completely eliminated.

- **Interaction & State** — `--primary`. Something is happening now, is selected, is on, or is live.
- **Identity & Ornament** — `--primary` (and `--mushaf-ornament` / `--mushaf-metadata` inside the reading surface). Who or what this is, where you are, a page's own metadata, overlines, and manuscript ornaments.
- **Recoverable Notices** — `--warning` / `--warning-foreground`.
- **Destructive Actions** — `--destructive`.

Apply accents intentionally; an accent that appears everywhere signals nothing. Emerald green is calibrated to ensure WCAG AA contrast against cards, desk surfaces, and pages across all three themes (Light, Gold, Dark).

## Control hierarchy

**Group the inert; let the live one stand apart.** Several secondary or inert affordances sit together in one recessed well, reading as a single dimmed cluster instead of several things that look clickable. The control that actually does something sits outside the well, warmer at rest, and is the only element on that surface allowed a state colour.

A live control expresses idle, loading, active and error from **one** state token, so it can never show two readings of itself at once.

One focus ring everywhere: a gap in the chrome colour, then the state accent.

## Cards and surfaces

- **Grouped sections with hairline rows, not stacks of identical cards.** Related rows share one surface; the group carries the border and the radius. Eight floating cards are eight competing objects.
- A section is introduced by an **overline** — small, tracked out, warm, with a rule that fades away from the label.
- A card is warranted when its content is genuinely a separate object the user might act on, move, or dismiss — not merely when several rows appear together.
- **Sanctioned separate-card grids:** an index of navigable objects (the home surah index) is a grid of separate `.fq-card` tiles, one per object — the user rejected the shared-container version. Rows *inside* one object (the marks of one surah) still share its card with hairlines.
- Clickable cards and tiles anticipate interaction with depth on hover — a small lift and a deeper cast — never a sideways move or a colour shift. Keep focus visible and disable the motion for reduced-motion and touch.
- Inert values read as evidence, not controls: plain text, never button chrome.
- Rounded corners with meaningful radius — `rounded-[20px]` for primary content cards, `rounded-xl` / `rounded-lg` for secondary surfaces.
- **Layered frames**: where a double border is called for, implement it as an outer border plus an absolutely-positioned inner frame (`inset-[10px] border border-primary/20 rounded-xl pointer-events-none`), not nested padding divs.

## Depth

**Depth rules are shared by all themes; only values differ.** Never scope a depth rule by theme to serve one theme — retune that theme's tokens instead.

The brightness ladder, one order for every theme:

```
creases  <  desk  ≤  chrome  <  page face
```

**The page is the brightest surface**, because it is what the lamp is on. Measured at desk (desk / chrome / page): light 89.0 / 94.9 / 99.0, gold 82.7 / 92.9 / 96.3, dark 6.7 / 8.0 / 12.4.

Light and gold have shadow headroom, so lift is a real cast plus a white rim along the top edge. **Dark does not**: `--background` is RGB `(7,15,23)`, about 7 points from black, so a declared shadow produces no visible pixels. Dark carries the same lift with a lighter face and a warm rim, spread wide and soft rather than dropped tight.

**Never add a drop shadow to a dark surface expecting lift** — including floating dark chrome, which takes an opaque raised face and a warm rim, never a shadow and never translucent glass. This is a measurement of the medium, not a preference.

"Raised" means raised relative to its own medium: a recessed well is lighter than its bar on dark and darker than it on light. Read the rule, not the direction.

## Atmosphere

A room has a light source and it has corners. The reading desk carries two inert layers — a **lamp** pooled where the page sits, and a **vignette** closing the corners — and neither ever paints over a Qur'an pixel.

**A light source is expressed in whichever channel the surface has headroom for**, and that is measured, never assumed: lightness on a dark or a warm desk, **temperature** on a light cool one where there is no room to brighten. Values for one theme cannot be ported to another.

The page face **may** be lit; the pool belongs to the **spread**, anchored at each card's seam edge so the two halves join at the gutter rather than making two pools and a bright seam — and only where two facing pages are actually on screen. A lone page has no gutter to join across and keeps the centred default.

Both desk layers are **dropped entirely** where the page is full-bleed and there is no surround to act on. A vignette with nothing to darken is noise. Drop the layer; do not weaken it.

## Ornamental elements

**Ornament is drawn, not typed.** A hairline rule tapering into an open diamond, rendered from CSS. Glyph characters (`✦`, `◆`) read as footnote markers at small sizes and inherit the text font's quirks. One asset, mirrored, serves both flanks of a symmetric pair.

Ornament is **identity**, so it takes the warm accent in every theme — including the mushaf's header-band marks, footer markers, page metadata, and the surah frame.

**The surah frame keeps exactly one colour role.** A previous three-role model needed per-theme overrides in two separate bands purely to collapse itself back to one colour.

Ornament closes and frames; it never divides, never sits inside the reading column, and never overlays Qur'an text. Ornaments are `pointer-events-none` in a high `z-index` layer.

## Type

The **reading size is a contract, not an aesthetic** — ADR 0054 and `docs/standards/quran-rendering.md`. No principle here may move it.

The interface scale is small, dense and quiet so nothing in the chrome competes with the page: a semibold wordmark/title, a compact page-orientation line that truncates rather than wraps, small tracked-out muted secondary orientation, and the smallest tracked step reserved for section overlines. Non-reader routes follow the canonical UI Type Scale (max UI weight `600`, `11px` floor, shared `PageShell`/`PageHeader`/`SurfaceCard` primitives) in [ADR 0081](../architecture/adr/0081-ui-type-scale-and-surface-primitives.md).

## Information hierarchy

**Classify every piece of data before choosing any style.** Write the table in the plan (see `docs/workflow/plan-task.md`); size, weight and colour then follow from the tier, never from convenience. Where the tier of a field is genuinely unclear, ask — do not guess.

| Tier | What it is | Treatment (non-reader UI) | Examples |
|---|---|---|---|
| **1 · Content** | The thing the user came for | Largest on the surface; its own line; content font (`font-uthmanic` for Qur'an, ~16–17px in lists; surah-name glyph ~24–28px in headers) | Marked verse/word, surah name glyph, resume location |
| **2 · Section & identity** | What a group or object *is* | Card/section title `text-sm font-semibold` (14px); in-row type labels `text-[13px] font-medium` with their icon | Section titles ("القراءة", "فهرس السور"), mark category |
| **3 · Details** | Facts about tier 1 that help locate it | `text-xs text-muted-foreground` (12px), sits **beside** the tier-2 label it qualifies, never on the far edge | Verse and page, verses count, revelation place |
| **4 · Secondary** | Rarely needed; context only | `text-[11px] text-muted-foreground`, or hidden in a tooltip / accessible name | Relative time, counts, comment author |

- **Body text** (user-written comments, descriptions) is `text-[13px]` regular, full contrast — never bold, never boxed with a border.
- **Bold is earned.** `font-semibold` belongs to tier-2 titles and numeric KPIs only. A tier-4 field rendered bold or at body size is a bug.
- **Distinction comes from form before colour:** a pill, an icon, a glyph font, a separate line. Use colour only per [Semantic data colour](#semantic-data-colour).
- **Compact over sprawling:** related tier-3/4 facts share one line; a row spends at most one line on tier 1 and one on its metadata. A long tier-1 value takes its own line rather than squeezing its metadata.
- **No middle-dot (`·`) or bullet (`•`) separators in UI text.** Never join metadata, counts, or labels with `·` or `•` (e.g. `٩٩ صفحة · ١٠٢٤ آية`). Separate distinct facts via layout, spacing, or separate lines, and use natural locale punctuation where items form a phrase — parentheses `(…)` for equivalent unit conversions (`٩٩ صفحة (١٠٢٤ آية)`), or a locale comma (`، ` / `, `) for clauses.

## Semantic data colour

The surface stays **one accent (emerald) plus neutrals**. A second hue is allowed only where the colour already *means* something elsewhere in the app, and then only on the smallest carrier:

- **Mark categories** colour their **icon only** with the category's reader-highlight colour (`MARK_CATEGORIES[*].badgeText`); the pill, label and row stay neutral. Never a coloured background, border or text block.
- Streak flame turns `text-destructive` red when the streak is live (>1 day); neutral otherwise.
- Never invent a colour for decoration or to "add life" — the user reads that as "too many colours".
- Neutral fills for chips, bubbles and count pills use `bg-foreground/[0.06] dark:bg-foreground/10`, not `bg-muted` — `muted` vanishes against `card` in dark.

## Approved patterns

Reuse these before inventing; each is in production and user-approved. Reference screenshots: [`reference/home-phone-light.png`](reference/home-phone-light.png), [`reference/home-desktop-gold.png`](reference/home-desktop-gold.png), [`reference/marks-phone-light.png`](reference/marks-phone-light.png), [`reference/marks-desktop-dark.png`](reference/marks-desktop-dark.png) (captured 2026-12-30 with seeded data; the reader's own surface is not covered).

| Pattern | Where | Shape |
|---|---|---|
| **Resume card** | `app/components/home/HomeContinueReadingCard.tsx` | Emerald card, faint geometric ornament mask (`public/images/surah-ornament.png`), "آخر موضع" overline, surah glyph, "page N of 604" + thin progress bar, circular action at the end edge. Phone: one card with a light footer (streak, due awrad); desktop: two equal cards side by side. |
| **Streak** | `app/components/home/HomeActivity.tsx` | Always a number; lucide `Flame`, red when >1 day. |
| **Index tile grid** | `app/components/SurahList.tsx`, `SurahListItem.tsx` | 1/2/3/4 columns of separate single-colour `.fq-card` tiles: `SurahNumberStar` + glyph name + revelation tag on top, verses/page footer under a hairline, ornament mask on the end edge at ~0.1 opacity. |
| **Group card** | `app/components/marks/MyMarksList.tsx` | One card per group; header = `SurahNumberStar` (compact) + surah glyph + 11px count pill; hairline-separated rows. |
| **Data row** | `MyMarksList.tsx` | Line 1: category pill (coloured icon + 13px label) then 12px location details right beside it, remove button alone at the end. Line 2: tier-1 content, truncating. |
| **Comment thread** | `MyMarksList.tsx` (`MarkComment`) | Connector line curving from the category icon into a 28px initial avatar (author in tooltip); width-fitted bubble (`rounded-2xl rounded-ss-md`, neutral fill) with 13px text, 2-line clamp; 11px relative time beneath. |
| **Filter chips** | `MyMarksList.tsx` | One `role="group"` row of `aria-pressed` pills, 36px high, 13px medium; scrolls sideways on phones, wraps from `md`; active = solid primary, inactive = card + border; icons monochrome. |
| **Navigation tabs** | `SegmentedTabs.tsx`, `components/ui/tabs.tsx`, `Sidebar.tsx` | Unboxed `border-b border-border` strip; active tab is `font-semibold text-foreground` with a `2.5px` rounded emerald bottom bar (`bg-primary dark:bg-accent-foreground`); inactive is `text-muted-foreground`. |
| **Choice chips** | `app/components/ui/choice-chip.ts`, `CustomWirdForm.tsx`, `StartPointPicker.tsx`, `PlanEnrollForm.tsx`, `OfflineMemorizationSection.tsx` | Unboxed `flex flex-wrap` row of compact content-sized `rounded-full` pills (`bg-foreground/[0.06] dark:bg-foreground/[0.09]` idle; `bg-accent border-primary/35 text-accent-foreground font-semibold` active). Icons sit inline beside labels (`size-3.5`), never tall stacked boxes. |
| **Long lists** | `useAllMarks` | Infinite scroll with a "Load more" fallback — not numbered pagination. |

Hover on any clickable card or tile is **depth only** (`fq-hover-lift`): a 2px lift and a deeper cast, never a colour change or sideways move.

## Taste ledger

What the user accepted and rejected during #743. Check new work against the rejected column before showing it.

| Rejected | Accepted instead |
|---|---|
| A book icon as the resume decoration; an 8-point star there too | The shared geometric ornament mask |
| A full-width resume card; empty space beside the phone arrow | Phone: one combined card; desktop: two equal cards |
| Two-tone cards | One surface colour per card |
| Hover that slides sideways or changes colour | Depth-only hover |
| A flat page where everything is muted text — "no visual distinction" | Distinct forms per tier: glyph header, pill, content line, bubble |
| A bordered well around comments; a font that differs from the UI | Plain 13px body text in a neutral bubble |
| The comment author bold and as large as the filters | Author in a tooltip on the avatar |
| Coloured category badges everywhere ("too many colours") | Monochrome UI; category colour on the icon only |
| Category name far from its icon; details on the opposite edge | Icon + name in one pill; details right beside it |
| A comment squeezed by stacked indents on phones | Avatar under the category icon, bubble to the card edge |
| Numbered pagination | Infinite scroll |
| An accent-tinted icon tile (green icon in a green square) leading each list row | The marks Data row: a neutral pill holding a muted icon + the 13px label, details beside it |
| The same generic icon (e.g. the custom-wird sparkle) on every row — "they all look alike" | The icon encodes what the item *is or asks for* (custom wird → its activity: read / listen / memorize / review); a generic icon only as a fallback |
| Middle-dot (`·`) or bullet (`•`) separators between metadata or values (e.g. "٩٩ صفحة · ١٠٢٤ آية") | Separate via spacing, separate lines, or natural punctuation — parentheses `(…)` for equivalent units, locale commas (`، ` / `, `) for clauses |
| Boxed segmented tab tracks (`bg-muted` / `bg-foreground/8%` with `bg-card` active cutout) or tall full-width stacked icon boxes for form pickers | Sleek emerald underline tabs for section navigation; unboxed compact `rounded-full` tonal choice chips (inline icon beside label) for form and settings pickers |

## Navigation buttons

Circular `<Link>` or `<button>`, **not** icon-as-button. On the reading desk they are quiet rims that warm on hover, not filled chips — two saturated blobs flanking the page compete with it. Icon: `ChevronLeft` / `ChevronRight` from lucide-react, thin stroke.

Page arrows exist only where there is a **gutter to sit in**. Where the page is full-bleed they are dropped, not shrunk onto the page; those bands navigate by swipe.

Never use a filled or circle-wrapped icon variant (e.g. `ArrowRightCircle`, `CircleChevronRight`) — they read as too heavy.

## Icons

- Source: `lucide-react` only (per DECISIONS.md)
- Default `strokeWidth`: prefer `1.6`–`1.8` for UI chrome; `2` only where emphasis is needed
- Choose the bare shape variant over the outlined-circle variant when both exist

## Motion

Short and understated: colour, background and border transitions around 160ms on a plain ease. A looping indicator is the only continuous animation, and only while something is genuinely in progress.

**Motion never signals hierarchy** — placement, contrast or the state accent does that.

**No design may depend on hover.** Hover refines; it never reveals. The one sanctioned exception is **tier-4 information** (see [Information hierarchy](#information-hierarchy)) — e.g. a comment author's name — which may live in a hover/focus tooltip provided it is also keyboard-focusable and present in the accessible name. Nothing a user needs to act on may live there.

Under `prefers-reduced-motion: reduce`, every animation and transition collapses to effectively zero, declared once per surface rather than per component.

## Screen sizes

Three device classes. Band selection is **CSS-gated**, never UA detection or a JS breakpoint in the display path, so the correct band paints on the first frame.

| Band | Page | Surround |
|---|---|---|
| **compact** `<1024px` | one page | none — full-bleed |
| **spread** `1024–1366px` | facing pages | none — full-bleed |
| **desk** `≥1367×800` | facing pages | the reading desk |

Production matches this exactly as of subtask 5.1c; the `768–1023px` inset band it used to carry is
gone. Keep `MOBILE_QUERY` in `use-is-mobile.ts` numerically identical to the compact blocks in
`globals.css`.

**Chrome loses information as the viewport narrows; the mushaf never loses reading size.** Shed in order of what earns its width: ornament first, then wordmark and inert clusters, then secondary orientation and tertiary utilities. The identity mark and the one live control survive every band.

**Chrome reserves space; it never overlaps the mushaf.** A transport that has no room to sit beside the page moves to a bar that reserves **height**, never width, so line length is untouched.

See `design-language.md` §11 for the full per-rule table.

---

## Standing UI & Interaction Rules

- **No raw number inputs.** Never use raw `<input type="number">` (browser spinners, unlocalized numerals, poor mobile ergonomics). Always use purpose-built numeric controls: `QuantityStepper` for counts/quantities/paces, or a searchable `NumberCombobox` / `Command` dropdown for bounded discrete sets (pages 1–604, ayah bounds). Display values must always be localized via `toLocaleNumeral`.
- **Nice scrollbars on all scrollable regions (`fq-scroll-nice`).** Every custom scroll container (`overflow-y-auto`, `overflow-x-auto`) must carry the `fq-scroll-nice` class utility to ensure clean, subtle scrollbars across all browsers, themes, and dialogs instead of raw OS scrollbars.
- **i18n parameter interpolation via next-intl.** Never perform manual string manipulation (e.g. `.replace("{count}", ...)`). Always supply interpolation variables via `next-intl`'s parameter object `t("key", { count: ... })`. Note that the project wrapper `@hooks/use-translations` is strictly for simple string lookups without parameters; for ICU interpolation with parameters, import `useTranslations` directly from `next-intl` (see `docs/standards/i18n.md`).

---

## Process

When asked to enhance or polish UI beyond a spec, use `/frontend-design` — it makes opinionated choices grounded in this document rather than defaulting to generic patterns.
