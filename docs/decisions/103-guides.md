# 103 — Guides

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
- A guide can ask questions first (`options`, such as which motor). Each answer
  fills in `{{words}}`, picks `//? motor=neo` … `//? end` blocks in the
  templates, and decides which steps show (`when`). A question can have a `when`
  too, so it's only asked after certain answers.
- A guide whose `libraries` are missing from the project can't be started, and the
  form says why.
- Guides need a project whose `RobotContainer.java` has `// SLOT: <id> import`,
  `subsystem`, and `buttons` comments. Each guide lists the slots it can use,
  with that slot's controller and buttons. A second arm takes the next free one.
  So guides can be done in any order, or by several students at once: git merges
  them without conflicts, and no two share a button.
- Starting one copies the templates, then calls Save
  ([100](./100-team-save.md)), whose first save makes `work/<login>/<name>`.
- Progress is `.guides/<key>.json` in the project, so it follows the branch.
  Finish deletes it, and the `// GUIDE:` comments.
- A robot has only one of some parts. Their guide sets `asksName: false`, and the
  part is always called `example`.
- Every guide needs REVLib and AdvantageKit. Others go in the guide's `libraries`.
- Steps find code by comment or pattern, never by line number.
- The control plane writes `/config/guide-jump.json`; the bundled extension
  ([045](./045-sim-debugging.md)) opens the file and highlights the line, or
  selects the value to type over. It then writes `/config/guide-shown`. If that
  doesn't come, the code window is dead (a workspace that idled out and woke up
  leaves it so), and the bar offers to load it again.
- Checks read files on disk. If one fails, the extension is asked to save open
  files and the check runs again, up to twice, because the editor saves a second
  or more after typing.
- Checks are plain code: numbers worked out the way Java does (`150 / 7` is 21),
  CAN IDs compared with others of the same kind (SPARK, CANcoder, gyro), digital
  input ports compared with other sensors (constants named `...DigitalPort`), code compared without
  spacing or comments, and whether the simulation is running the latest code, is
  enabled, and has a controller on the right port.
- Every step ends in `action`: one bold sentence that says what to do.
- Everything in the container runs as the student.

## Also here

- The extension closes VSCodium's empty chat panel and its bottom panel once per
  workspace, and hides the bottom panel again when WPILib runs its first build.
- A controller or the keyboard can be the driver (port 0) or the operator (1).
- Import takes `https://github.com/<owner>/<repo>/tree/<branch>`.

- Builds write some classes, such as `ArmReadingsAutoLogged`, and the Java
  extension doesn't notice new ones. Our extension reloads the Java project once
  when one appears, so a new part doesn't stay full of false errors.

## Limits

- Nobody is stopped from skipping a step, and the checks can't tell whether a
  number is right for the real robot.
- New guides need a server update.
- The arm guide is for REV motor controllers and WPILib 2026 command-based
  projects with REVLib and AdvantageKit. Hardware code is in one file, `...HardwareReal.java`, so
  that one changes for 2027.

## Adding a guide

Give each code step an `answer`. `guides.test.ts` then walks the whole guide,
checks that every step fails untouched and passes once solved, and that each
jump lands, once for each mix of options. `GUIDE_TEST_OUTPUT=<dir>` keeps the finished code for a real build.

## The swerve guide

Students configure and tune it; they don't write it. The code is AdvantageKit's
Spark swerve template for 26.0.2 (BSD, notice kept in `files/`), changed for:

- MK4i modules with CANcoders. The steering motor's encoder starts from the
  CANcoder and is used from then on, as AdvantageKit's documentation suggests.
- The team's rules: `kInstalled`, `RobotParts`, SLOT lines, `kName` constants.
- No PathPlanner yet. `getPose`, `setPose`, `getChassisSpeeds` and `runVelocity`
  are there for it.
- Measuring with held buttons in Test mode, not from the autonomous chooser, so
  letting go stops the robot.
- Two template details: wheel positions had track width and wheel base swapped,
  which only matters on a robot that isn't square; and resetting forward ignored
  the red alliance.
