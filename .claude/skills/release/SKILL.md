---
name: release
description: Run the release process — full via /release <major|minor|patch>, or a single phase via /release cut <bump> | /release promote | /release sync. Triggers GitHub Actions; the agent triggers, polls, and relays.
---

# /release

One entry point for the release flow. Route on the first argument:

| `/release …` | Section in [`docs/workflow/release.md`](../../../docs/workflow/release.md) |
|---|---|
| _(empty)_ \| `major` \| `minor` \| `patch` | **Full Release Orchestration** — inspect `origin/prod..origin/main`, auto-determine bump when omitted (usually `minor`), then cut → promote → sync → final-merge checkpoint (no staging pause; `stg` is not hosted) |
| `cut` \| `cut major` \| `cut minor` \| `cut patch` | **Cut Release** — trigger `cut-release.yml` only (auto-determine bump from `origin/prod..origin/main` if omitted) |
| `promote` | **Promote Release** — trigger `promote-release.yml` only |
| `sync` | **Sync Main from Prod** — trigger `sync-main-from-prod.yml` only |
| unrecognized first arg | Ask which subcommand to run |

Read and follow the matching section. These trigger GitHub Action workflows (`cut-release.yml`, `promote-release.yml`, `sync-main-from-prod.yml`) — do not run the underlying git/gh steps yourself.
