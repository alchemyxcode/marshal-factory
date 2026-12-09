import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

// What differs between the two systems the runner supports: macOS (launchd) and Linux (systemd).

export const isMac = process.platform === "darwin";

/** Where the runner's service writes its log, so rollout can read the startup lines back. */
export function runnerLogPath(platform: NodeJS.Platform = process.platform, home = homedir(), env = process.env) {
  if (platform === "darwin") return join(home, "Library/Logs/marshal-factory/runner.log");
  const state = env.XDG_STATE_HOME?.trim() || join(home, ".local/state");
  return join(state, "marshal-factory/runner.log");
}

/** Opens a URL in the desktop's browser; a headless machine just prints it. */
export function openInBrowser(url: string) {
  execFile(isMac ? "open" : "xdg-open", [url], (error) => {
    if (error) console.log(`could not open a browser; open ${url} yourself`);
  });
}
