# 100 — Team Save: students' work goes to GitHub without student credentials

Numbered from 100 so this fork's decisions don't collide with upstream's.

## Decision

A **Save** button commits the project to `work/<github-login>/<topic>` and
pushes it with a GitHub App the team owns. The code is in
`apps/control/src/team-save/` and `apps/web/src/components/TeamSave/`; the rest
of CodeRunner is touched in as few places as possible so upstream still merges.

1. Git steps that touch the student's repository run in their container, as
   their user (`scripts.ts`).
2. New commits leave the container as a `git bundle`, which is data only.
3. The control plane fetches the bundle into its own bare mirror
   (`data/team-git/`), and pushes from there with a one-hour token limited to
   that repository's contents (`mirror.ts`, `github-app.ts`).

## Why

- **Git never runs on a student's repository in the control plane.** Repository
  config, hooks, and filters can run commands, and the control plane holds the
  Docker socket.
- **No token enters a container.** A shared token there would let any student
  overwrite anyone's branch. Per-student tokens need a setup step, and an OAuth
  token with write access reaches all of a student's public repositories.
- **`assertPushable` is the last step before a push.** The branch must be one of
  the student's own `work/` branches, whatever the container reports. Pushes are
  never forced.
- **No migration.** CodeRunner refuses to start when the database has a
  migration the running version lacks, so a migration would break rolling back.
  State lives in `data/team.db`.
- **The GitHub App's installation list is the allowlist.** A repository the app
  isn't installed on can't be saved.

## Behavior worth knowing

- If GitHub has newer work on the branch, it is merged in the container. On a
  conflict the merge is undone and the save goes to a new `…-2` branch. The
  merge fetches anonymously, so on a private repository it always goes to a new
  branch.
- If GitHub is down, the commit stays in the workspace, the status stays
  "Unsaved changes", and the next Save sends it. A brand-new branch needs
  GitHub's branch list first, so there nothing is committed until it is back.
- `.vscode/settings.json` and `BuildConstants.java` are left out: CodeRunner and
  gversion rewrite them.
- Commits use the student's GitHub login and no-reply address.

## Settings

`TEAM_GITHUB_APP_ID`, `TEAM_GITHUB_APP_KEY_FILE` (default
`data/github-app.pem`), and `TEAM_SAVE` (`off`, `admin`, `all`; default
`admin`).

## Validation

`apps/control/src/__tests__/team-save.test.ts` runs the real scripts and mirror
against real repositories. On Dec 31, 2026 it was also run with a v0.7.0
workspace container on FRC_Reefscape_2025 and a local stand-in for GitHub.
