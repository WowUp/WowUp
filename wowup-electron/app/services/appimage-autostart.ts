import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "fs";
import { homedir } from "os";
import { basename, isAbsolute, join } from "path";

interface AutoLaunchOptions {
  name: string;
  isHidden: boolean;
}

/** The AppImage path is the launch target, while the existing desktop entry identifies the installed flavor. */
export class AppImageAutoLaunch {
  private readonly _directory: string;
  private readonly _desktopEntry: string;

  public constructor(
    private readonly _appImagePath: string,
    private readonly _options: AutoLaunchOptions,
    executablePath = process.execPath,
    configHome = process.env.XDG_CONFIG_HOME,
  ) {
    const configDirectory = configHome && isAbsolute(configHome) ? configHome : join(homedir(), ".config");
    this._directory = join(configDirectory, "autostart");
    this._desktopEntry = join(this._directory, `${basename(executablePath)}.desktop`);
  }

  public enable(): void {
    const hiddenArg = this._options.isHidden ? " --hidden" : "";
    const entry = [
      "[Desktop Entry]",
      "Type=Application",
      `Name=${this._options.name}`,
      `Exec=${quoteExecPath(this._appImagePath)}${hiddenArg}`,
      "StartupNotify=false",
      "Terminal=false",
      "",
    ].join("\n");

    mkdirSync(this._directory, { recursive: true });
    const stagingDirectory = mkdtempSync(join(this._directory, ".wowup-autostart-"));
    const stagedEntry = join(stagingDirectory, "entry");
    try {
      writeFileSync(stagedEntry, entry);
      renameSync(stagedEntry, this._desktopEntry);
    } finally {
      rmSync(stagingDirectory, { recursive: true, force: true });
    }
  }

  public disable(): void {
    rmSync(this._desktopEntry, { force: true });
  }
}

export function quoteExecPath(path: string): string {
  // The desktop entry parser unescapes the string before parsing the quoted command.
  const escaped = path
    .replace(/["`$\\]/g, "\\$&")
    .replace(/\\/g, "\\\\")
    .replace(/\t/g, "\\t")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
    .replace(/%/g, "%%");
  return `"${escaped}"`;
}
