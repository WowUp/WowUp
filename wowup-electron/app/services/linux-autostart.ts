import { randomUUID } from "crypto";
import { mkdir, rename, rm, writeFile } from "fs/promises";
import { homedir } from "os";
import { basename, isAbsolute, join } from "path";
import type { Settings } from "electron";

export async function setLinuxAutostart(
  settings: Pick<Settings, "openAtLogin" | "args">,
  app: { name: string; executablePath: string },
  env = process.env,
  home = homedir(),
): Promise<void> {
  const configHome =
    env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : join(home, ".config");
  const autostartDir = join(configHome, "autostart");
  // Keep auto-launch's filename so an upgrade replaces the existing entry for this flavor.
  const desktopPath = join(autostartDir, `${basename(app.executablePath)}.desktop`);

  if (!settings.openAtLogin) {
    await rm(desktopPath, { force: true });
    return;
  }

  // The executable inside an AppImage is mounted at a temporary path and disappears on exit.
  const launchPath = env.APPIMAGE && isAbsolute(env.APPIMAGE) ? env.APPIMAGE : app.executablePath;
  const hiddenArg = settings.args?.includes("--hidden") ? " --hidden" : "";
  const desktopEntry = [
    "[Desktop Entry]",
    "Type=Application",
    `Name=${app.name}`,
    `Exec=${quoteExecPath(launchPath)}${hiddenArg}`,
    "StartupNotify=false",
    "Terminal=false",
    "",
  ].join("\n");

  await mkdir(autostartDir, { recursive: true });
  const tempPath = `${desktopPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, desktopEntry, { flag: "wx" });
    await rename(tempPath, desktopPath);
  } finally {
    await rm(tempPath, { force: true });
  }
}

function quoteExecPath(path: string): string {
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
