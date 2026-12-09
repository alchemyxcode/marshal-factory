import assert from "node:assert/strict";
import { runnerLogPath } from "../lib/platform";
import { systemdUnit, UNIT_NAME } from "../lib/runner-service";

// The Linux runner service: where it logs and the systemd unit it installs. No database needed.

assert.equal(runnerLogPath("darwin", "/Users/a", {}), "/Users/a/Library/Logs/marshal-factory/runner.log", "macOS keeps its log path");
assert.equal(runnerLogPath("linux", "/home/a", {}), "/home/a/.local/state/marshal-factory/runner.log", "Linux logs under ~/.local/state");
assert.equal(runnerLogPath("linux", "/home/a", { XDG_STATE_HOME: "/data/state" }), "/data/state/marshal-factory/runner.log", "XDG_STATE_HOME wins");

const input = {
  bun: "/home/a/.bun/bin/bun",
  root: "/home/a/code/marshal-factory",
  path: "/home/a/.bun/bin:/usr/bin:/bin",
  home: "/home/a",
  t3: "/home/a/.t3/bin/t3",
  logPath: "/home/a/.local/state/marshal-factory/runner.log",
};
const unit = systemdUnit(input);
assert.equal(UNIT_NAME, "marshal-factory-runner.service");
assert.match(unit, /^ExecStart=\/home\/a\/\.bun\/bin\/bun \/home\/a\/code\/marshal-factory\/runner\/index\.ts$/m, "runs the runner with bun");
assert.match(unit, /^WorkingDirectory=\/home\/a\/code\/marshal-factory$/m, "from the live checkout");
assert.match(unit, /^Restart=always$/m, "restarts when it exits, like launchd's KeepAlive");
assert.match(unit, /^RestartSec=10$/m, "waits 10 s between restarts, like ThrottleInterval");
assert.match(unit, /^Environment=T3CODE_CLI_PATH=\/home\/a\/\.t3\/bin\/t3$/m, "passes the t3 path");
assert.match(unit, /^StandardOutput=append:\/home\/a\/\.local\/state\/marshal-factory\/runner\.log$/m, "appends to the log rollout reads");
assert.match(unit, /^WantedBy=default\.target$/m, "starts with the user session");
assert.equal(systemdUnit(input), unit, "the same input gives the same unit, so a re-run leaves it alone");

const spaced = systemdUnit({ ...input, root: "/home/a/my code/marshal-factory" });
assert.match(spaced, /^ExecStart=\/home\/a\/\.bun\/bin\/bun "\/home\/a\/my code\/marshal-factory\/runner\/index\.ts"$/m, "paths with spaces are quoted");
assert.throws(() => systemdUnit({ ...input, logPath: "/home/a/my logs/runner.log" }), /spaces/, "a log path with spaces is refused");
assert.throws(() => systemdUnit({ ...input, root: '/home/a/"x"' }), /unsupported/, "quotes in a path are refused");

console.log("linux-service regressions passed");
