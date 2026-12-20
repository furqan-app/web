---
name: plan-fq-task
description: Socratic planning and investigation for Furqan features and bugs. Produces a docs/plans/<slug>.md spec before any code is written.
---

# /plan-fq-task

Read and follow [`docs/workflow/plan-task.md`](../../../docs/workflow/plan-task.md).

After completing the ADR check (step 4 in the workflow doc), do these steps before writing the plan:

## Step 5 — Ensure a GitHub issue

Every task must have a GitHub issue on `furqan-app/web` before implementation starts.

- Check whether an issue already covers this work: `gh issue list --search "<keywords>" --state open`, or ask the user if unsure.
- If none exists, create one with `status:todo`:
  ```bash
  gh issue create --repo furqan-app/web --title "<plan title>" \
    --body "<one-paragraph summary>\n\n_Plan: docs/plans/<slug>.md_" \
    --label "status:todo"
  ```
- Set the native Issue Type (Task/Bug/Feature — separate from labels; the `gh` CLI has no flag for this, it's GraphQL-only):
  ```bash
  NODE_ID=$(gh api repos/furqan-app/web/issues/<issue-number> --jq .node_id)
  gh api graphql -f query='
    mutation($issueId: ID!, $issueTypeId: ID!) {
      updateIssueIssueType(input: {issueId: $issueId, issueTypeId: $issueTypeId}) {
        issue { number issueType { name } }
      }
    }' -f issueId="$NODE_ID" -f issueTypeId="<type-id>"
  ```
  Type IDs for this org (`furqan-app`): Task `IT_kwDOCyJLuM4BcAGi`, Bug `IT_kwDOCyJLuM4BcAGj`, Feature `IT_kwDOCyJLuM4BcAGk`. Use Bug/Feature matching the plan's `Type`; anything else stays `Task`.
- Note the issue number/URL — `/start-fq-task` and `/ship-fq-task` will need it later.

## Step 6 — Create the worktree

Derive the slug from the planned filename (e.g. `fix-search-debounce`).
Always fetch latest first: `git fetch origin`. Base new branches on updated `origin/main` by default (unless explicitly specified to start from another branch).

1. Check whether a worktree already exists: `git worktree list | grep furqan-<slug>`
2. If none exists, derive branch `<type>/<issue-number>-<short-description>` and run:
   ```bash
   # If branch does NOT exist yet (defaults to origin/main):
   git fetch origin
   git worktree add ../furqan-<slug> -b <branch-name> origin/main

   # If starting from a specific base branch:
   git fetch origin
   git worktree add ../furqan-<slug> -b <branch-name> <base-branch>

   # If branch already exists:
   git worktree add ../furqan-<slug> <branch-name>
   ```
3. Record in `~/.claude/furqan-worktrees.json`:
   ```json
   { "<slug>": { "worktreePath": "../furqan-<slug>", "branch": "<branch-name>" } }
   ```
4. Resolve absolute path `<abs>` via `git worktree list | grep furqan-<slug> | awk '{print $1}'`.

## Step 7 — Write the plan

Write all plan-phase files into `<abs>`:
- Plan: `<abs>/docs/plans/<slug>.md` — opens with the YAML frontmatter block (see the plan file format in the workflow doc / [ADR 0059](../../../docs/architecture/adr/0059-plan-lifecycle-frontmatter-and-index.md))
- ADR (if created in step 4): `<abs>/docs/architecture/adr/NNNN-<slug>.md`
- Decision entry (if any): the matching `<abs>/docs/architecture/decisions/*.md` file (and `<abs>/docs/architecture/DECISIONS.md` if a new domain row or invariant is needed)

Then regenerate the plans index from inside `<abs>` (`gen-plans-index.sh` resolves `ROOT` from the caller's cwd via `git rev-parse --show-toplevel`, not from the script's path, so running it from the main repo targets the main repo instead of the worktree): `(cd <abs> && bash .claude/skills/scripts/gen-plans-index.sh)` and stage `<abs>/docs/plans/INDEX.md` with the plan.

Use the plan file format from the workflow doc.

---
<!-- original content preserved below this line for reference only -->

## What this skill does (legacy)

**For features:** Reads the codebase and asks adversarial questions one at a time until shared understanding is reached, verifies the proposed solution against concrete examples, then writes a spec.

**For bugs:** Investigates root cause through the codebase first (reads relevant files, traces data flow, forms a hypothesis), builds shared understanding with the user through real data and examples, then writes a spec.

**The plan is the last thing written — not the first.** Reaching agreement on the what and the how comes before any document is produced. Do not write the plan until the user has confirmed the solution handles all known cases.

Output: `docs/plans/<slug>.md`. May also produce `docs/architecture/adr/NNNN-<slug>.md`.

## Steps

0. **Check for an existing related plan — before anything else**
   - Read `docs/plans/INDEX.md` (one row per active plan: area, title, status, type) and scan the rows in this task's `area` for a plan touching the same component/feature/bug class, even if the current ask feels small or unrelated to what that plan's title suggests.
   - If one fits (e.g. this is a follow-on, a regression from it, or the same bug class), extend that plan with a new `## Addendum` section instead of creating a new file — do not create a new plan file. Reset its frontmatter `status` to `ready-to-implement` if it was `implemented`, then regenerate `INDEX.md`.
   - If genuinely unrelated to anything existing, proceed to a new plan file as normal.
   - This check is a literal, mandatory action every time, not a background principle — it has been skipped before despite being documented, so don't rely on remembering it; just read `INDEX.md`.
   - `INDEX.md` lists active plans only. The ~100 finished plans in `docs/plans/archive/` are history — never open one for context; their durable content is in `docs/architecture/decisions/*.md` + ADRs.

1. **Load context — mandatory gate, before investigating or writing anything**
   - Read `docs/architecture/DECISIONS.md` (the index): its Non-negotiable Invariants block always, plus the 1–3 `docs/architecture/decisions/*.md` domain files this task touches — not every one. When a decision links an ADR in `docs/architecture/adr/`, open that ADR too for the full constraint. Non-negotiable: the plan must not contradict it, and if it needs to, raise that with the user and supersede it (flip the section `**Status:**`) — never silently.
   - Read the relevant standards file(s) from `docs/standards/` based on the task domain.
   - **If step 0 found an existing plan to extend, read that plan in full — especially its `Constraints` and `What NOT to Do` sections.** If it still carries a `## Addendum` (rare — addenda are folded into the body on ship), the newest one is the current source of truth and approaches a later addendum revised are dead — never re-propose them. Your new addendum must stay consistent with every still-active constraint above it.

2. **Investigate (bugs) or clarify (features)**

   For bugs:
   - Trace the bug through the codebase before asking anything
   - Read all files in the relevant data flow
   - Form a root cause hypothesis
   - Present your findings clearly — what you found, what you think the root cause is, and what approach you'd take — then ask **one clarifying question** at a time
   - Wait for each answer before asking the next

   For features:
   - Read the parts of the codebase the feature will touch
   - Ask one adversarial question at a time — wait for the answer before asking the next
   - Questions should surface: scope ambiguity, edge cases, mobile/RTL behavior, interaction with existing systems, timing concerns
   - If the task removes or relocates an existing UI trigger/control, explicitly verify every breakpoint and route that used it still has equivalent access before writing "unchanged" anywhere in the plan — check what else depends on it, don't assume. (A past plan removed an always-visible floating sidebar trigger and replaced it with a mobile-only one, silently leaving desktop with no way to open the sidebar — see `docs/plans/mobile-nav-ux.md` Addendum 3.)

3. **Verify the solution together — before writing anything**

   First, assess task complexity. A task is **simple** if it meets ALL of these:
   - The change is in one obvious place with no branching logic
   - There are no edge cases (nothing that could behave differently based on data, state, or context)
   - The solution is fully visible from reading the code — no derivation, no algorithm, no classification

   Examples of simple tasks: fix a typo, swap a color token, change a CSS value, add a missing translation key, rename a prop.

   **For simple tasks:** State the change in one sentence and ask "does this look right?" — one confirmation, then write the plan.

   **For everything else (any branching logic, algorithm, data derivation, or non-obvious edge case):** Run the full verification below. Do not skip it because the solution "seems clear" — this session's surah banner bug looked straightforward and still had non-trivial cases (bismillah-only pages, mid-page starts, multi-surah pages) that only surfaced through shared verification.

   - **Propose the decision tree, not just the approach.** For any logic with branching (conditions, rules, classifications), lay it out explicitly — a table or if/then list — so the user can read it and spot gaps. Do not describe it in prose and call it done.
   - **Ask the user for concrete test cases.** Say: "Can you share some real examples — page data, DB output, screenshots — so we can walk through them?" If the user already shared data earlier in the conversation, use it now.
   - **Walk through every example together.** For each case the user provides, show what your algorithm/approach would produce for that specific input. Explain the reasoning step by step. This is not optional even when the answer seems obvious — the act of saying it out loud is what surfaces wrong assumptions.
   - **Ask one verification question at a time.** If a case is ambiguous, resolve it before moving to the next. If an example breaks the proposed approach, revise the approach and re-verify — do not proceed to the plan with an unresolved case.
   - **Do not write the plan until the user confirms all cases are handled correctly.** The signal is explicit agreement: "yes", "that's right", "looks good" — not silence or the absence of objection.

4. **ADR check — do this before writing the plan**

   Ask yourself: did the investigation surface any non-obvious architectural decisions — constraints, encoding contracts, font pairings, security rules, data-flow invariants — that a future developer would not know from reading the code?

   If yes:
   - Determine the next ADR number (`ls docs/architecture/adr/` to check)
   - Create `docs/architecture/adr/NNNN-<slug>.md` now, before writing the plan
   - Add a `## ` section (`**Status:** active`) in the matching `docs/architecture/decisions/*.md` file; new domain → new file + a Domains-table row in `DECISIONS.md`; cross-cutting rule → also a one-liner in `DECISIONS.md`'s Non-negotiable Invariants block

   If no new decisions: skip this step.

5. **Ensure a GitHub issue exists**

   Every task must have a GitHub issue on `furqan-app/web` before implementation starts.

   - Check whether an issue already covers this work: `gh issue list --search "<keywords>" --state open`, or ask the user if unsure.
   - If none exists, create one with `status:todo`:
     ```bash
     gh issue create --repo furqan-app/web --title "<plan title>" \
       --body "<one-paragraph summary>\n\n_Plan: docs/plans/<slug>.md_" \
       --label "status:todo"
     ```
   - Set the native Issue Type via GraphQL (Task `IT_kwDOCyJLuM4BcAGi`, Bug `IT_kwDOCyJLuM4BcAGj`, Feature `IT_kwDOCyJLuM4BcAGk` — see Step 5 above for the exact call).
   - Note the issue number/URL — `/start-fq-task` and `/ship-fq-task` will need it later.

6. **Create the worktree**

   Derive the slug from the planned filename (e.g. `fix-search-debounce`). Then:

   - Check whether a worktree already exists: `git worktree list | grep furqan-<slug>`
   - If one exists, skip the rest of this step — the plan will be written into that worktree in step 7.
   - If none exists:
     1. Derive the branch name from the GitHub issue using the project convention: `<type>/<issue-number>-<short-description>` (e.g. `feature/83-git-worktrees-workflow`)
     2. Check whether the branch already exists: `git branch --list <branch-name>`
        ```bash
        # Branch does NOT exist yet (defaults to origin/main):
        git fetch origin
        git worktree add ../furqan-<slug> -b <branch-name> origin/main

        # If starting from a specific base branch:
        git fetch origin
        git worktree add ../furqan-<slug> -b <branch-name> <base-branch>

        # Branch already exists:
        git worktree add ../furqan-<slug> <branch-name>
        ```
     3. Record the entry in `~/.claude/furqan-worktrees.json` (merge with existing — do not overwrite):
        ```json
        { "<slug>": { "worktreePath": "../furqan-<slug>", "branch": "<branch-name>" } }
        ```
        Omit `port` here — it is assigned by `/start-fq-task` when the dev server is started.

   **Do not** symlink `node_modules`, `.env.local`, or start a dev server here — those steps belong in `/start-fq-task`.

   After creating (or finding) the worktree, resolve its **absolute path** once — `git worktree list | grep furqan-<slug> | awk '{print $1}'` — and use that absolute path (`<abs>` below) for every subsequent file write and command. Never build paths from the relative `../furqan-<slug>` form: it resolves against the shell's cwd, and the Write tool silently creates any missing directories, so a wrong resolution has produced plan files in a stray directory outside the repo.

7. **Write the plan**
   - Write all plan-phase files into the worktree (at its resolved absolute path `<abs>`), not the main repo:
     - Plan: `<abs>/docs/plans/<slug>.md`
     - ADR (if created in step 4): `<abs>/docs/architecture/adr/NNNN-<slug>.md`
     - Decision entry (if any): the matching `<abs>/docs/architecture/decisions/*.md` file
   - Plan content:
     - What we're building / what the bug is
     - Root cause (bugs) or approach (features)
     - The verified decision tree / algorithm (include the table or if/then list agreed in step 3)
     - The concrete examples that were walked through and their expected outputs
     - Files to change and what changes
     - Edge cases and decisions made
     - What NOT to do (constraints discovered)
     - Reference any ADRs created in step 4

## Plan file format

Every plan opens with a YAML frontmatter block ([ADR 0059](../../../docs/architecture/adr/0059-plan-lifecycle-frontmatter-and-index.md)) — `INDEX.md` is generated from it. `area` is one value from the fixed vocabulary in ADR 0059, never free text.

```yaml
---
title: <matches the # H1>
type: bug | feature | chore
date: YYYY-MM-DD
status: ready-to-implement    # | in-progress | implemented | superseded | unknown
area: <one value>             # ADR 0059 vocabulary
supersedes: [<slug>]          # omit if none
issue: <bare number>          # omit if none
adr: [<NNNN>]                 # omit if none
---
```

```markdown
# <Task Title>

## Summary
One paragraph.

## Root Cause / Approach
...

## Decision Tree / Algorithm
The verified if/then logic or classification table agreed with the user in step 3.

## Verified Test Cases
The concrete examples walked through in step 3 and what the algorithm produces for each.

## Files to Change
- `path/to/file.ts` — what changes and why
- ...

## Constraints
- ...

## What NOT to Do
- ... (approaches ruled out, superseded, or explicitly out of scope)

## Decisions Made
- ...
```

`## What NOT to Do` is a required section — `/start-fq-task` reads it to avoid re-implementing a superseded approach. If nothing is ruled out yet, keep the heading with a single "None known" bullet rather than omitting it.

## Anti-patterns to avoid

- Do not create a new plan file without first checking `docs/plans/INDEX.md` for an existing related one — extend it instead if the bug/feature class matches.
- Do not hand-edit `docs/plans/INDEX.md` — it is generated from plan frontmatter by `gen-plans-index.sh`.
- Do not write a plan that contradicts an ADR or a still-active constraint/`What NOT to Do` item in the plan you are extending. If the task genuinely requires overriding one, surface it to the user and supersede it explicitly — never silently.
- Do not re-propose an approach that a later addendum already revised or reverted.
- Do not ask multiple questions at once — one at a time, always.
- Do not write the plan before step 3 is complete and the user has confirmed all cases.
- Do not run the full verification loop on simple tasks (one obvious location, no branching, no edge cases) — a single "does this look right?" confirmation is enough.
- Do not describe the decision tree in prose — make it a table or explicit if/then list the user can read and verify.
- Do not treat silence as agreement — wait for an explicit confirmation before writing the plan.
- Do not skip the ADR check — run it explicitly before writing the plan.
- Do not put the ADR check after the plan — it must come before.
- Do not write plan files into the main repo working tree — they must go into the worktree created in step 6, addressed by its resolved **absolute** path. Writing to the main repo leaves them absent from the feature branch; writing via the relative `../furqan-<slug>` form has created stray directories outside the repo.
- Do not create the worktree before the GitHub issue exists — the branch name is derived from the issue number.
- Do not add an addendum while the branch is still open — edit the plan in place instead. Addenda are for corrections made when returning to a merged task on a new branch; mid-task they just create reconciliation noise.
- Do not write documentation (plans, COMPONENTS.md, decisions/*.md, standards files) with illustrative code blocks when a prose rule captures the constraint fully — one tight sentence beats a code block. Keep a code example only when the exact syntax or shape is the constraint (e.g. an API envelope, a Prisma field name, a non-obvious import path).
