# 102 — Guides

Step-by-step help for adding a subsystem to the open project, with no AI. The
student writes the code; the guide points at the place, shows less and less, and
checks each step. Lessons ([029](./029-lessons-and-modules.md)) replace the
workspace. Guides add to it.

## Decision

- **Picked in Switch project, followed in a bar across the top.** A right-pane
  tab would hide AdvantageScope, which is needed for tuning, and the editor
  column is too narrow.
- **The bar is part of the web shell**, not a VS Code panel. Those load from
  `vscode-cdn.net` ([036](./036-vscodium-web-migration.md)).
- **CodeTour was rejected.** It can't check a step or select a value, and its
  Insert Code writes line changes back to the tour file.

## How

- A guide is `guides/<id>/`: `guide.json` (steps; format in
  `packages/contracts/src/guide-definition.ts`) and `files/` (templates with
  `{{words}}`). Nothing in the app names a particular guide.
- Starting one copies the templates, then calls Save
  ([100](./100-team-save.md)), whose first save makes `work/<login>/<name>`.
- Progress is `.guides/<key>.json` in the project, so it follows the branch.
  Finish deletes it, and the `// GUIDE:` comments.
- Steps find code by comment or pattern, never by line number.
- The control plane writes `/config/guide-jump.json`; the bundled extension
  ([045](./045-sim-debugging.md)) opens the file and highlights the line, or
  selects the value to type over.
- Checks read files on disk. If one fails, the extension is asked to save open
  files and the check runs once more, because the editor saves a second or more
  after typing.
- Checks are plain code: numbers worked out the way Java does (`150 / 7` is 21),
  CAN IDs compared with other SPARKs in the project, code compared without
  spacing or comments, and whether the simulation is running.
- Everything in the container runs as the student.

## Also here

- `ScopePane` shrinks AdvantageScope below 800 by 400 pixels, where it would show
  only "Not enough space". Done in the shell because patching AdvantageScope
  needs a 30-minute compile.
- The extension closes VSCodium's empty chat panel once per workspace.

## Limits

- Nobody is stopped from skipping a step, and the checks can't tell whether a
  number is right for the real robot.
- New guides need a server update.
- The arm guide is for one SPARK MAX with a NEO, in a project that has
  AdvantageKit and REVLib. It compiles with 2025 and 2026 libraries, not 2027.

## Adding a guide

Give each code step an `answer`. `guides.test.ts` then walks the whole guide,
checks that every step fails untouched and passes once solved, and that each
jump lands. `GUIDE_TEST_OUTPUT=<dir>` keeps the finished code for a real build.
