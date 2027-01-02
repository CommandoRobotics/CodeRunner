# 103 — Check button

## Decision

**Check** runs the robot project's own `./check` script (build, tests, startup,
auto, teleop) in the student's workspace and shows the result. It is the same
script GitHub runs on a pull request, so the two agree. It uses no AI, doesn't
save, and doesn't change the student's files.

The button appears only when the project has `check` and `tools/RobotCheck.java`.

## How

- **The script decides.** Exit code 0 is a pass, 1 a problem in the code, 2
  "couldn't check". Anything else, such as being killed, is also "couldn't
  check": an unexpected end must never look like a pass, or like the student's
  mistake. `build/check/result.json` adds the file and line. Older scripts
  without it still show the summary they print.
- **A result belongs to exact files.** The project is fingerprinted before the
  check starts, leaving out files that CodeRunner and the build rewrite. Any
  edit since, even during the check, shows "Changed since last check".
- **One or the other.** A check and a simulation need the same port, and
  `stop-sim.sh` would kill the check's robot program. Check stops a running
  simulation first. Starting one asks, then cancels the check and waits for it:
  `RunManager.onInterrupt` covers every way a simulation starts or stops.
- **Simulations run as root, checks as the student.** Before a check, a root
  step stops the simulation and hands over the build files it left, or Gradle
  can't replace them.
- **Cancel signals the process.** Ending `docker exec` leaves its processes
  running. The check's pid is kept in a file, and SIGTERM lets the script stop
  what it started and put back what it changed.
- **Two at once.** More wait in line. A build needs most of two cores.
- **Show me** opens the file with VS Code's own command line, through the socket
  each open editor keeps in the container, so the image needs no changes.

## Limits

- Results are in memory. After a server restart, check again.
- Stopped after 10 minutes.
- With the editor's Java helper loaded, a check used up to 2.8 GB on the 2025
  robot project, close to a 3 GB workspace limit. If memory runs out, the
  result is "couldn't check".

## Settings

`TEAM_CHECK`: `off`, `admin` (default), or `all`.
