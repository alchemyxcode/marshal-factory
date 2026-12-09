import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { isMac, runnerLogPath } from "../lib/platform";
import { systemdUnit, UNIT_NAME } from "../lib/runner-service";

// Installs the runner as a service that starts at login, restarts when it exits, and logs to
// runnerLogPath(): a launchd LaunchAgent on macOS, a systemd user unit on Linux.
// Re-running with nothing changed leaves it alone.
//   bun scripts/install-runner.ts [--uninstall]

export const LABEL = "com.marshal-factory.runner";
const root = join(import.meta.dirname, "..");
const logPath = runnerLogPath();
const uninstall = process.argv.includes("--uninstall");

const which = (bin: string) => execFileSync("/usr/bin/which", [bin], { encoding: "utf8" }).trim();

// The service starts with a bare PATH, so carry the directories of every tool the runner calls.
const tools = ["bun", "git"].map(which);
// T3 exports its CLI path only to sessions it starts; the daemon gets it from here.
// T3 installs its launcher at ~/.t3/bin/t3 and puts it on the login shell's PATH; the service has neither.
const t3 = () => process.env.T3CODE_CLI_PATH ?? [join(homedir(), ".t3/bin/t3")].find(existsSync) ?? which("t3");
// macOS keeps its original PATH so existing LaunchAgents don't reinstall; Linux adds t3's folder and /usr/local/bin.
const servicePath = () =>
  [...new Set([...tools.map(dirname), ...(isMac ? [] : [dirname(t3()), "/usr/local/bin"]), "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");

if (isMac) installLaunchd();
else installSystemd();

function installLaunchd() {
  const plistPath = join(homedir(), "Library/LaunchAgents", `${LABEL}.plist`);
  const domain = `gui/${userInfo().uid}`;
  const launchctl = (...args: string[]) => execFileSync("/bin/launchctl", args, { encoding: "utf8", stdio: "pipe" });
  const loaded = () => {
    try {
      launchctl("print", `${domain}/${LABEL}`);
      return true;
    } catch {
      return false;
    }
  };

  if (uninstall) {
    if (loaded()) launchctl("bootout", `${domain}/${LABEL}`);
    console.log(`unloaded  ${LABEL}; ${plistPath} left in place`);
    process.exit(0);
  }

  const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${escape(tools[0]!)}</string><string>${escape(join(root, "runner/index.ts"))}</string></array>
  <key>WorkingDirectory</key><string>${escape(root)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${escape(servicePath())}</string>
    <key>HOME</key><string>${escape(homedir())}</string>
    <key>T3CODE_CLI_PATH</key><string>${escape(t3())}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${escape(logPath)}</string>
  <key>StandardErrorPath</key><string>${escape(logPath)}</string>
</dict>
</plist>
`;

  mkdirSync(dirname(plistPath), { recursive: true });
  mkdirSync(dirname(logPath), { recursive: true });
  const changed = !existsSync(plistPath) || readFileSync(plistPath, "utf8") !== plist;
  if (changed) writeFileSync(plistPath, plist);
  if (changed && loaded()) {
    launchctl("bootout", `${domain}/${LABEL}`);
    // bootout returns before the old process is gone; bootstrap fails until it is.
    for (let i = 0; i < 50 && loaded(); i++) execFileSync("/bin/sleep", ["0.2"]);
  }
  const wasLoaded = loaded();
  if (changed || !wasLoaded) launchctl("bootstrap", domain, plistPath);
  console.log(`${changed ? "installed" : wasLoaded ? "unchanged" : "loaded"} ${LABEL}; log ${logPath}`);
}

function installSystemd() {
  const configHome = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  const unitPath = join(configHome, "systemd/user", UNIT_NAME);
  const systemctl = (...args: string[]) => execFileSync("systemctl", ["--user", ...args], { encoding: "utf8", stdio: "pipe" });
  const active = () => {
    try {
      return systemctl("is-active", UNIT_NAME).trim() === "active";
    } catch {
      return false;
    }
  };

  if (uninstall) {
    // --now stops it; rollout relies on the runner being gone when this returns.
    try {
      systemctl("disable", "--now", UNIT_NAME);
    } catch {
      // not installed or already stopped
    }
    console.log(`stopped  ${UNIT_NAME}; ${unitPath} left in place`);
    process.exit(0);
  }

  const unit = systemdUnit({ bun: tools[0]!, root, path: servicePath(), home: homedir(), t3: t3(), logPath });
  mkdirSync(dirname(unitPath), { recursive: true });
  mkdirSync(dirname(logPath), { recursive: true });
  const changed = !existsSync(unitPath) || readFileSync(unitPath, "utf8") !== unit;
  if (changed) {
    writeFileSync(unitPath, unit);
    systemctl("daemon-reload");
  }
  const wasActive = active();
  systemctl("enable", UNIT_NAME);
  if (changed && wasActive) systemctl("restart", UNIT_NAME);
  else if (!wasActive) systemctl("start", UNIT_NAME);
  console.log(`${changed ? "installed" : wasActive ? "unchanged" : "started"} ${UNIT_NAME}; log ${logPath}`);

  // Without lingering, systemd stops user services when you log out.
  const linger = (() => {
    try {
      return execFileSync("loginctl", ["show-user", userInfo().username, "--property=Linger"], { encoding: "utf8" }).trim();
    } catch {
      return "";
    }
  })();
  if (linger !== "Linger=yes") console.log(`tip: run \`sudo loginctl enable-linger ${userInfo().username}\` so the runner keeps going after you log out`);
}
