# Plans Index

Generated from each plan's YAML frontmatter by `.claude/skills/scripts/gen-plans-index.sh` ([ADR 0059](../architecture/adr/0059-plan-lifecycle-frontmatter-and-index.md)). Do not hand-edit — regenerate after adding or changing a plan.

153 active plans.

104 finished plans are archived — see [archive/INDEX.md](archive/INDEX.md). Never load an archived plan for background context; its durable content lives in `docs/architecture/decisions/*.md` + ADRs.

| Area | Plan | Status | Type |
|---|---|---|---|
| a11y | [Fix Dialog Missing Title/Description A11y Warnings](fix-dialog-missing-description.md) | implemented | bug |
| api | [Fix ByteString Crash on Non-ASCII Usernames in Auth Middleware](fix-arabic-username-auth-header.md) | implemented | bug |
| api | [Fix RSC Cache Poisoning on Hostinger](fix-rsc-cache-poisoning.md) | implemented | bug |
| api | [Next 16 Auth Verification, proxy.ts Migration, App Router Sweep & Hardening](next16-auth-router-hardening.md) | implemented | chore |
| api | [Reader and sidebar SSR + Quran API routes from static files](static-reader-and-quran-api.md) | implemented | feature |
| awrad | [Batch small fixes 630–635 (custom-wird range, husun label, endDate validation, e2e/docs alignment, dialog close label)](batch-630-635-small-fixes.md) | ready-to-implement | bug |
| awrad | [Awrad Dashboard: Dedicated motivation & progress hub with per-activity streaks](599-awrad-progress-dashboard.md) | implemented | feature |
| awrad | [Awrad Notifications: turn on the daily wird reminder — enqueue layer, content-aware dispatch & per-user time picker](600-daily-wird-reminder.md) | implemented | feature |
| awrad | [Awrad Reader UX: Refine PlansWidget into an unobtrusive, page-scoped check-off shortcut](597-reader-wird-checkoff.md) | implemented | feature |
| awrad | [Awrad Smart Completion: Dwell time & recitation playback detection with smart nudge and opt-in auto-write](598-smart-completion-detection.md) | implemented | feature |
| awrad | [Custom wird creation & edit UI in /plans (two-decision form: range + cadence)](610-custom-wird-ui.md) | implemented | feature |
| awrad | [Custom wird engine + storage: user-authored single-track plan definitions](608-custom-wird-engine.md) | implemented | feature |
| awrad | [Custom wird enrollment API: range + cadence resolution & validation](609-custom-wird-enrollment-api.md) | implemented | feature |
| awrad | [Daily Awrad & Learning Plans Engine (Foundation)](awrad-learning-plans.md) | implemented | feature |
| awrad | [Daily Awrad UI](daily-awrad-ui.md) | implemented | feature |
| awrad | [Daily wird presets: add memorize & review flavours, reframe as \"Daily wird — <activity>\" + optional start point](607-daily-wird-activity-flavours.md) | implemented | feature |
| awrad | [Daily-Recurring Custom Wirds with Full-Range Wrap](daily-recurring-custom-wirds.md) | implemented | feature |
| awrad | [Quran Heart Memorization Map & Visual Progress Hub](651-quran-heart-map.md) | implemented | feature |
| awrad | [Smart Heart Pulse Wird Plan](652-heart-pulse-wird.md) | implemented | feature |
| awrad | [Unify Awrad Creation Flow and Consolidate Main Plans Tabs](unify-awrad-creation-and-tabs.md) | implemented | feature |
| awrad | [Verse & Fractional-Page Granularity for Awrad](awrad-verse-granularity.md) | implemented | feature |
| awrad | [Weekly-Recurring Custom Wirds with Matching Weekly Reminders](weekly-custom-wirds.md) | implemented | feature |
| ci | [Cloud Android build — debug APK artifact on demand](android-debug-apk.md) | ready-to-implement | feature |
| ci | [Signed release build — upload keystore plus CI-signed AAB for Play internal testing](signed-release-build.md) | ready-to-implement | feature |
| ci | [CI Quality Gate: PR Lint, Typecheck & Vitest Workflow](ci-quality-gate.md) | implemented | feature |
| ci | [Dev Ergonomics: Local Dev Server for Playwright & Build Worker CPU Limit](local-build-and-test-ergonomics.md) | implemented | feature |
| ci | [Local E2E runs against a production build, like CI](local-e2e-build-path.md) | implemented | chore |
| ci | [Next 16 foundation: Next + React 19 + next-intl 4 + ESLint 9 + async sweep](next16-foundation.md) | implemented | chore |
| ci | [Security - safe same-major patches for critical and high runtime packages](patch-critical-high-runtime-deps.md) | implemented | chore |
| ci | [Security cleanup - remove unused packages and move @capacitor/cli to devDependencies](cleanup-unused-packages.md) | implemented | chore |
| ci | [Security: Update @capacitor/cli to 8.7.1 (tar 8, xcode 4) and document deferrals](capacitor-cli-tar8.md) | implemented | chore |
| ci | [Security: Update dev/build tools & safe transitive lockfile dependencies](update-dev-build-deps.md) | implemented | chore |
| ci | [Skip visual e2e on config-only PRs](skip-e2e-config-changes.md) | implemented | feature |
| ci | [Visual E2E Testing in the Workflow](visual-e2e-testing.md) | implemented | feature |
| db | [Adopt Prisma Migrations for furqan_app](adopt-prisma-migrations.md) | implemented | feature |
| db | [Fix Prisma Connection Exhaustion on Next.js Dev Hot-Reload](fix-dev-hmr-prisma-connections.md) | implemented | bug |
| db | [Retire furqan_quran database](retire-furqan-quran-db.md) | implemented | chore |
| i18n | [Arabic translation quality: leaked English, empty keys, broken plurals, weak phrasing](arabic-translation-quality-fixes.md) | ready-to-implement | bug |
| marks | [Offline-First Marks — umbrella](offline-first-marks/INDEX.md) | ready-to-implement | feature |
| marks | [Granular Teacher/Viewer Permissions & Dedicated Student Workspace](granular-share-permissions-student-workspace.md) | in-progress | feature |
| marks | [Copy and Share Verses from Mark Modal](copy-share-verses.md) | implemented | feature |
| marks | [E2E: offline and guest marking coverage](offline-first-marks/552-e2e-coverage.md) | implemented | chore |
| marks | [Local marks store module](offline-first-marks/546-local-store.md) | implemented | feature |
| marks | [MarkModal: offline marking + guest marking in the installed PWA](offline-first-marks/550-markmodal-gates.md) | implemented | feature |
| marks | [Marks API: full-sync mode + share getSortKey](offline-first-marks/545-api-full-sync.md) | implemented | chore |
| marks | [Marks sync engine (push-then-pull)](offline-first-marks/547-sync-engine.md) | implemented | feature |
| marks | [Marks: stale-write guard via client_updated_at](offline-first-marks/544-stale-write-guard.md) | implemented | chore |
| marks | [My Marks reads the local store; ungate the page in the PWA](offline-first-marks/551-my-marks-store.md) | implemented | feature |
| marks | [Reader renders marks from the local store](offline-first-marks/548-reader-store-reads.md) | implemented | feature |
| marks | [Service worker: marks GET must be NetworkOnly](offline-first-marks/549-sw-networkonly.md) | implemented | chore |
| marks | [Sign-out flushes pending marks and confirms when any remain](offline-first-marks/561-signout-flush.md) | implemented | feature |
| marks | [Verse/Word Comments](verse-word-comments.md) | implemented | feature |
| marks | [Wire the marks store + sync engine into the app lifecycle](offline-first-marks/560-sync-wiring.md) | implemented | fix |
| nav | [Close Overlays on Back-Swipe (Mobile/Tablet PWA)](close-overlays-on-back-swipe.md) | implemented | bug |
| nav | [Complex E2E & Fix — Locale Switching & Bi-Directional Reader Navigation](e2e-locale-switching.md) | implemented | feature |
| nav | [Complex E2E & Fix: Multi-Layer Overlay Stacks, Gesture Interrupts & History Traversal](e2e-overlay-stacks-history.md) | implemented | feature |
| nav | [Desktop Navbar Redesign: Icon-Chip Theming, Spacing, Search Consolidation](desktop-navbar-font-bg.md) | implemented | feature |
| nav | [Fix Sidebar Bottom Clip](fix-sidebar-bottom-clip.md) | implemented | bug |
| nav | [Mobile Navigation UX](mobile-nav-ux.md) | implemented | feature |
| nav | [Native-Like Nav & Reader Transport with Material Tonal Chrome](native-nav-reader-transport.md) | implemented | feature |
| nav | [Native-Like Sheets, Dialogs, and Tonal Overlay Surfaces](native-sheets-dialogs.md) | implemented | feature |
| nav | [Reader Nav Overlay (mobile + tablet)](tablet-nav-overlay.md) | implemented | feature |
| nav | [Restructure Navigation for Clean UX](restructure-navigation.md) | implemented | feature |
| nav | [Save Last Read Page + Navbar Link to Resume](save-last-read-page.md) | implemented | feature |
| nav | [Sidebar Surah Indicator & Active Scroll](sidebar-surah-indicator.md) | implemented | feature |
| notifications | [Fix dedicated reminder title fallback](fix-dedicated-reminder-title.md) | implemented | bug |
| observability | [Next 16 observability migration (Sentry v11)](next16-sentry-migration.md) | implemented | chore |
| observability | [Security - remove unused nodemailer and email notification channel](remove-nodemailer-email-channel.md) | implemented | chore |
| pwa | [Auth return fails silently in shell — route failed exchanges to the retry UI](auth-audible-failure.md) | implemented | bug |
| pwa | [Auth return lands before the session cookie commits — verify session before landing](auth-session-race.md) | implemented | bug |
| pwa | [Auth return lost on cold start — consume the launch URL on listener mount](auth-coldstart-launch-url.md) | implemented | bug |
| pwa | [Capacitor Android: Close overlays on back and exit app via App.exitApp() on double-back in reader](capacitor-android-back-exit.md) | implemented | bug |
| pwa | [Capacitor Cold Launch — Route Entry Through launch.html to Resume Last-Read Page](capacitor-cold-launch-resume.md) | implemented | bug |
| pwa | [Feature: Browser Fullscreen Focus Mode (desktop)](feature-pwa-fullscreen-focus-mode.md) | implemented | feature |
| pwa | [Fix mobile shell status bar and navigation bar overlap in Capacitor](fix-mobile-shell-status-bar-overlap.md) | implemented | bug |
| pwa | [Fix web sign-in provider selection & Android shell activity result forwarding](fix-signin-web-and-android-shell.md) | implemented | Bug |
| pwa | [Fix: Users See Stale App After Deployment (Service Worker Cache)](fix-sw-stale-cache.md) | implemented | bug |
| pwa | [Mobile app (phone + tablet, iOS + Android) via Capacitor hosted shell](mobile-app-capacitor.md) | implemented | feature |
| pwa | [Mobile PWA Chrome Vertical Padding & Safe-Area Inset](mobile-pwa-chrome-vertical-padding.md) | implemented | bug |
| pwa | [Mobile PWA Safe Area and Indicator Ergonomics](fix-mobile-pwa-safe-area-and-footer.md) | implemented | bug |
| pwa | [Next 16 i18n & PWA verification, next-intl patch, and contract tests](next16-i18n-pwa.md) | implemented | chore |
| pwa | [PWA Cold Launch Splash-Continuity Cover](pwa-launch-splash-continuity.md) | implemented | feature |
| pwa | [PWA Conversion + Offline Quran Page Reading](pwa-offline-support.md) | implemented | feature |
| pwa | [Restore Continue Reading nav icon on installed PWA](restore-continue-reading-pwa-icon.md) | implemented | bug |
| pwa | [Slim the native shell — stop bundling public/ web assets into the APK](slim-native-shell-assets.md) | implemented | chore |
| pwa | [Fix native auth return hijack — scope App Links, log auth errors, refresh session after landing](fix-native-auth-link-scope.md) | superseded | bug |
| reader | [Arrow Controls on Desktop](arrow-controls-desktop.md) | implemented | feature |
| reader | [Complex E2E & Fix: Boundary Wrap-Arounds & Error Route Recovery Navigation](e2e-boundary-wraparound-recovery.md) | implemented | feature |
| reader | [Fix QuranSafha Swipe Flicker (font-ready flash + mark re-renders)](fix-safha-swipe-flicker.md) | implemented | bug |
| reader | [Fix Reader Back-Exit Guard on Page Navigation & Capacitor Parity (Mobile/Tablet)](fix-reader-back-exit-guard.md) | implemented | bug |
| reader | [Fix Reversed Mobile Swipe Navigation Direction](fix-mobile-swipe-direction.md) | implemented | bug |
| reader | [Fix tablet-band reader for non-touch laptops via input-capability gating](fix-tablet-band-fine-pointer.md) | implemented | bug |
| reader | [Fix Tajweed Mushaf Swipe Flicker](fix-tajweed-swipe-flicker.md) | implemented | bug |
| reader | [Loading Placeholder Toggles the Scrollbar, Reflowing the Whole Document](fix-panel-placeholder-reflow.md) | implemented | bug |
| reader | [Mobile Landscape Full-Width Scroll Spike](mobile-landscape-scroll.md) | implemented | feature |
| reader | [Mushaf Double-Page Spread Toggle](mushaf-double-page-view.md) | implemented | feature |
| reader | [Native Touch Long-Press for Word Marking](native-word-long-press.md) | implemented | bug |
| reader | [Nocturnal Reader Lab — Desktop RTL](reader-lab-nocturnal-desktop.md) | implemented | feature |
| reader | [Page Turn Blanks the Reader on Slow Networks](fix-page-turn-blank-slow-network.md) | implemented | bug |
| reader | [Reader Swipe Performance: Persistent Client Pager](reader-persistent-pager.md) | implemented | feature |
| reader | [Reduce Desktop Mushaf Safha Card Margins, Flush Tablet Spread, and 6-Layer Paper Stack](desktop-safha-card-padding.md) | implemented | feature |
| reader | [Stabilize Tajweed Stylesheet Injection and Extend Swipe Hover Suppression](tajweed-stylesheet-hover-suppression.md) | implemented | bug |
| recitation | [Add Quran Recitation Playback with Reciter Selection](recitation-playback.md) | implemented | feature |
| recitation | [Fix Recitation Start Point Overwrite on Custom Stop Point Selection](fix-recitation-custom-stop-start-point.md) | implemented | bug |
| recitation | [Fix untranslated surah list in Offline Recitation settings](fix-offline-recitation-surah-i18n.md) | implemented | bug |
| recitation | [Fix Word-Level Timings for Sheikh Ahmad Al-Nufais (1008)](fix-ahmad-nufais-timings.md) | implemented | bug |
| recitation | [Listening Wird: Inline Playback on Assignment Rows](listening-wird-inline-playback.md) | implemented | feature |
| recitation | [Memorization Performance, Worker Offloading, Fast Far-Page Follow & Full Model Option](memorization-perf-and-accuracy.md) | implemented | bug |
| recitation | [On-Device TajweedFormer V4 Recitation & Live Tajweed Feedback Engine](tajweedformer-v4-recitation-and-tajweed.md) | implemented | feature |
| recitation | [Play Audio for Individual Words](word-audio-playback.md) | implemented | feature |
| recitation | [Reader Integration: Memorization Toolbar Trigger, Hint Button & End-to-End Flow](649-memorization-reader-integration.md) | implemented | feature |
| recitation | [Reader UI: Memorization Mode Styling & Zero-Reflow Word Masking/Revealing](648-memorization-reader-ui.md) | implemented | feature |
| recitation | [Recitation Bar: Vertical Rail (Desktop)](recitation-bar-vertical-rail.md) | implemented | feature |
| recitation | [Recitation Tracker: On-Device Offline Engine Adapter, Reveal Gate & Session Hook](647-on-device-recitation-tracker.md) | implemented | feature |
| recitation | [Recitation: Expand Reciter Roster (22 Full-Surah with Word Timings), Madd/Qasr Grouping, and Reciter Portrait Avatars](reciters-expansion-munfasil-avatars.md) | implemented | feature |
| recitation | [Recitation: Quick Playback Speed Selector on Player Bar & Vertical Rail](387-recitation-quick-playback-speed.md) | implemented | feature |
| release | [Update Production Domain to furqan.athar-group.com](update-prod-domain.md) | ready-to-implement | chore |
| release | [Protect prod Branch: Enforce Merges from release/* Only](protect-prod-branch.md) | implemented | feature |
| release | [Release-Branch Deployment Workflow](release-branch-workflow.md) | implemented | feature |
| release | [Update privacy policy copy for Google Play release](update-privacy-policy.md) | implemented | chore |
| rendering | [Add QCF V2 (Madani, 1421H) mushaf edition and keep QCF V1 as default](qcf-v2-mushaf-edition.md) | implemented | feature |
| rendering | [Add Tajweed color-coded mushaf mode](tajweed-mushaf-mode.md) | implemented | feature |
| rendering | [Fix Tajweed Mushaf Font Size to Match Regular Mushaf](fix-tajweed-font-size.md) | implemented | bug |
| rendering | [Fix ViewingChip IntlError: missing {name} interpolation variable](fix-viewing-chip-intl-interpolation.md) | implemented | bug |
| rendering | [Fix: Garbled Quran Text on Page Navigation + PWA Precache Bandwidth Throttle](fix-quran-page-font-loading.md) | implemented | bug |
| rendering | [Mobile Safha Orientation & Page Affordances](safha-ribbon-indicator.md) | implemented | feature |
| rendering | [Scale Reader Static Pages Across Locales (Default-Locale SSG + Non-Default ISR + Unified Locale Config)](scale-reader-static-pages-across-locales.md) | implemented | feature |
| search | [Dedicated Search Results Page with Infinite Scroll](search-results-page.md) | implemented | feature |
| search | [Fix Search Debounce Lag](fix-search-debounce-lag.md) | implemented | bug |
| search | [Fix search sheet blank space with soft keyboard in the native shell](fix-search-sheet-keyboard-geometry.md) | implemented | bug |
| search | [Local-only search, static plans/share/marks reads](local-search-and-static-app-reads.md) | implemented | feature |
| search | [Offline Quran Search Foundation (Index, Offline Engine, Paginated API)](search-foundation.md) | implemented | feature |
| seeder | [Reproducible Quran Database Seeder](reproducible-quran-seeder.md) | implemented | chore |
| seeder | [Static Quran indexes from external APIs without DB](static-quran-indexes.md) | implemented | feature |
| surah-layout | [Fix: Surah Banner Placement and Standalone Line Sizing](fix-surah-banner-placement.md) | implemented | bug |
| tafsir | [Tafsir: Offline Download & Cache Management for PWA](tafsir-offline-download.md) | implemented | feature |
| theming | [Design Migration — reader-lab language, app-wide](design-migration/INDEX.md) | in-progress | feature |
| theming | [App-wide UI consistency: calm typography scale, shared surfaces & visual polish](app-wide-ui-consistency.md) | implemented | feature |
| theming | [Dark Theme Visual Refinement — Unify Mushaf & App Shell Palette](dark-theme-mushaf-unification.md) | implemented | feature |
| theming | [Home Page Design Fixes & Native-Like Inner Lists](home-page-design-fixes.md) | implemented | feature |
| theming | [Native brand icons and splash from the Furqan mark](app-brand-icons.md) | implemented | feature |
| theming | [Reading-desk depth for light & gold — and de-duplicating the reader CSS](theme-depth-unification.md) | implemented | feature |
| theming | [Remove Homepage Basmala Overline and Recommended Surahs Section](remove-homepage-basmala-recommended.md) | implemented | feature |
| theming | [Replace placeholder logo with the Furqan brand mark (favicon, PWA icons, nav)](brand-mark-icons.md) | implemented | feature |
| theming | [Unify Accents: Replace Gold Accents and Ornaments with Emerald Green](unify-accents-gold-to-green.md) | implemented | feature |
| workflow | [Domain-split DECISIONS.md into decisions/*.md + thin always-loaded index](split-decisions-by-domain.md) | implemented | feature |
| workflow | [Epic #623 follow-up — resolve the 6 open orchestrator doc decisions in one PR](623-orchestrator-review-decisions.md) | implemented | chore |
| workflow | [Fleet Detection + On-Demand Setup (detect-fleet, setup-fq-fleet)](fleet-detection-setup.md) | implemented | feature |
| workflow | [fq-ask-human: Slack escalation — post a question, await a threaded human decision](fq-ask-human.md) | implemented | feature |
| workflow | [fq-delegate: fq-aware wrapper over the upstream delegate relays](fq-delegate.md) | implemented | feature |
| workflow | [orchestrate-fq-task: the align→plan→implement→review→retrospect→ship phase driver](orchestrate-fq-task.md) | implemented | feature |
| workflow | [Remove 5 workflow skills (impeccable, visualize-fq-design, compress-fq-docs, mujaz, ui-motion)](remove-workflow-skills.md) | implemented | feature |
| workflow | [AI-First Documentation & Workflow System](ai-docs-workflow-system.md) | superseded | feature |
