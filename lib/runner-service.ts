// Builds the systemd user unit that runs the runner on Linux. Pure, so the regressions can check it.

export const UNIT_NAME = "marshal-factory-runner.service";

export type UnitInput = { bun: string; root: string; path: string; home: string; t3: string; logPath: string };

/** systemd needs quoting for values with spaces; paths with a quote or newline are refused. */
const quote = (value: string) => {
  if (/["\n\\]/.test(value)) throw new Error(`unsupported character in ${JSON.stringify(value)}`);
  return /\s/.test(value) ? `"${value}"` : value;
};
const env = (key: string, value: string) => `Environment=${quote(`${key}=${value}`)}`;

export function systemdUnit({ bun, root, path, home, t3, logPath }: UnitInput) {
  // `append:` takes the rest of the line as the path, with no quoting.
  if (/\s/.test(logPath)) throw new Error(`the log path can't contain spaces: ${logPath}`);
  return `[Unit]
Description=marshal-factory runner
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${quote(bun)} ${quote(`${root}/runner/index.ts`)}
WorkingDirectory=${quote(root)}
${env("PATH", path)}
${env("HOME", home)}
${env("T3CODE_CLI_PATH", t3)}
Restart=always
RestartSec=10
StandardOutput=append:${logPath}
StandardError=append:${logPath}

[Install]
WantedBy=default.target
`;
}
