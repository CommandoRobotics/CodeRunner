# 105 — The start window

Builds on [100](./100-team-save.md), [101](./101-team-autosave.md), and
[103](./103-guides.md). Replaces the long list in **Switch project**.

## Decision

The window asks "What do you want to do?" and offers four options. Each has its
own color, which its pages, border, and main buttons keep until the project is
open.

| Option | Color | Does |
|---|---|---|
| Continue your work | yellow | The newest unfinished work in one click, or a list |
| Jump in to code | red | Any branch of this season's repository |
| Create from a guide | blue | Picks a guide and the code to add it to, then its questions |
| Sandboxed lessons | green | The lesson catalog, as before |

- **Colors belong to the option, not its place.** They are in
  `components/StartWindow/options.ts`, and a test fails if one changes. Students
  learn them, so they stay the same all season. Each option also has an icon and
  a title, because red and green look alike to some people.
- **Errors use an icon and a plain box**, since red already means "Jump in".
- **It opens once per browser tab**, and after signing out. A refresh or a break
  doesn't bring it back. This needs `TEAM_REPO`; without it, the window opens by
  itself only for an empty workspace, as before.

## This season's repository

`TEAM_REPO` names it, with `/tree/<branch>` if students start from a branch other
than `main`. Students are offered only that repository, because nothing else is
worked on during a season. Older robots are for reading, so the window links to
them on GitHub, where looking doesn't replace the open project. Admins also get
**Import from GitHub**. This is guidance, not a security limit: the server still
accepts any public repository.

- Autosaves, and `work/` branches already merged, are left out of the list.
- A student's own branch opens the way Continue does, so a newer autosave is
  offered rather than skipped.
- Opening this repository doesn't count toward the six imports an hour.

## Guides

`GuidePage` opens the chosen branch, then `GuideList` shows that guide's
questions (`only`). Continue your work reads `.guides/` from the newest Save or
autosave to say which step a project is on.
