# 101 — Autosave and recovery

Builds on [100](./100-team-save.md).

## Decision

Every two minutes, unsaved work in a running workspace is committed to
`autosave/<github-login>/<topic>` on GitHub (`_main` and the like for work not
on one of the student's own branches). The branch exists only while there is work
a Save doesn't cover: the next Save deletes it.

Students never look for it. **Switch project** backs up first and lists
unfinished work under **Continue your work**; **History** puts back any earlier
Save or autosave of the current project.

## How

- **Snapshots don't disturb the student.** They use their own index file and
  `commit-tree`, so the student's branch, staged files, and working files are
  untouched. Each commit's message records the branch and the commit it was made
  on.
- **Server first, GitHub second.** The snapshot goes into the mirror, then is
  pushed. With GitHub down, History and Restore still work, and the next sweep
  pushes the same snapshot.
- **Nothing unknown is overwritten.** Autosave branches are force-pushed, but
  with a lease on the exact commit this workspace last pushed. Anything else
  there, such as work from a lost server, is left alone and the new autosave goes
  to `…-2`. Deleting uses the same lease.
- **A new copy of a repository starts a new run.** The workspace's own
  `refs/coderunner/autosave` must match the server's record, so reimporting never
  continues, or replaces, an autosave the student hasn't restored.
- **Continuing starts from the commit the autosave was made on**, not from the
  newest main. Laying old files over a newer main would look like undoing
  everyone else's changes.
- **Restoring snapshots the current files first**, so it can be undone. Files
  travel into the container as a bundle with no history, because a shallow clone
  may lack the commits underneath.
- **Autosave branches don't count as saved.** "Unsaved" ignores them, since they
  get deleted.

## Not needed

There is no special autosave at idle stop or server update. Neither touches
project files, and the two-minute sweep has usually sent them already.

## Limits

- A file over 50 MB, or a Git project inside the project, is skipped and the
  status says "Not backed up". Switch project refuses to call that safe.
- An autosave the student declined ("Use last Save") stays on GitHub until
  someone deletes the branch. It is no longer offered once a newer Save exists.
- Continuing work is an import, so upstream's limit of six an hour applies.
- The server keeps the newest 30 runs of snapshots per workspace.

## Settings

`TEAM_AUTOSAVE_SECONDS` (default 120, `0` turns the sweep off; Switch project
still backs up).

## Validation

`apps/control/src/__tests__/team-autosave.test.ts`, and on Dec 31, 2026 a run
with real v0.7.0 containers: autosave by the sweep, all server data discarded, a
new server, import, restore, History, and Save. GitHub was a local stand-in,
except for fetching a commit by id, which was checked against github.com.
