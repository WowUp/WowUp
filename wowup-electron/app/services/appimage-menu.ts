import {
  accessSync,
  constants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { quoteExecPath } from "./appimage-autostart";

const OWNER_KEY = "X-WowUp-AppImage-Launcher";

function desktopValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
}

function desktopField(entry: string, key: string): string | undefined {
  return entry
    .split(/\r?\n(?=\[)/)
    .find((group) => group.startsWith("[Desktop Entry]"))
    ?.split(/\r?\n/)
    .find((line) => line.startsWith(key + "="))
    ?.slice(key.length + 1);
}

function writeDesktop(directory: string, file: string, entry: string, replace: boolean): void {
  mkdirSync(directory, { recursive: true });
  const staging = mkdtempSync(join(directory, ".appimage-menu-"));
  try {
    const temp = join(staging, "entry");
    writeFileSync(temp, entry);
    if (replace) renameSync(temp, file);
    else linkSync(temp, file);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function desktopEntryExists(dataDir: string, desktopFile: string): boolean {
  const directory = join(dataDir, "applications");
  const suffix = "-" + desktopFile.toLowerCase();
  return (
    existsSync(directory) &&
    readdirSync(directory).some((name) => name === desktopFile || name.toLowerCase().endsWith(suffix))
  );
}

export async function offerAppImageMenu(
  desktopId: string,
  userData: string,
  logo: string,
  confirm: () => Promise<boolean>,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const { APPIMAGE: image, APPDIR: appDir, XDG_DATA_HOME: dataHome } = env;
  if (
    platform !== "linux" ||
    !image ||
    !appDir ||
    !isAbsolute(image) ||
    !isAbsolute(appDir) ||
    resolve(image) === join(appDir, "AppRun") ||
    !/^[a-z0-9][a-z0-9._-]*$/i.test(desktopId)
  )
    return;

  const desktopFile = desktopId + ".desktop";
  const bundledEntry = join(appDir, desktopFile);
  if (!existsSync(bundledEntry) || !existsSync(logo) || !statSync(image).isFile()) return;
  accessSync(image, constants.X_OK);

  const dataDir = dataHome && isAbsolute(dataHome) ? dataHome : join(homedir(), ".local", "share");
  const appsDir = join(dataDir, "applications");
  const file = join(appsDir, desktopFile);
  const iconFolder = join(dataDir, desktopId);
  const icon = join(iconFolder, "appimage-icon.png");
  const answered = join(userData, desktopId + ".appimage-menu-answered");
  const original = readFileSync(bundledEntry, "utf8");
  const name = desktopField(original, "Name");
  if (!name || desktopField(original, "Type") !== "Application") return;

  const existing = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  const owned = existing !== undefined && lstatSync(file).isFile() && desktopField(existing, OWNER_KEY) === "true";
  const currentIcon = existing && desktopField(existing, "Icon");
  const repair =
    existing !== undefined &&
    lstatSync(file).isFile() &&
    desktopField(existing, "Name") === name &&
    currentIcon &&
    isAbsolute(currentIcon) &&
    !existsSync(currentIcon);

  if (!owned) {
    if (existsSync(answered) || (existing !== undefined && !repair)) return;
    if (!repair) {
      const systemDirs = (env.XDG_DATA_DIRS || "/usr/local/share:/usr/share")
        .split(":")
        .filter((dir) => isAbsolute(dir) && !resolve(dir).startsWith(resolve(appDir) + "/"));
      if ([dataDir, ...systemDirs].some((dir) => desktopEntryExists(dir, desktopFile))) return;
    }
    if (!(await confirm())) {
      writeFileSync(answered, "");
      return;
    }
  }

  const fields = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=" + name,
    "Exec=" + quoteExecPath(image) + " %U",
    "Icon=" + desktopValue(icon),
    "Terminal=false",
    ...["Comment", "Categories", "StartupWMClass"].flatMap((key) => {
      const value = desktopField(original, key);
      return value ? [key + "=" + value] : [];
    }),
    OWNER_KEY + "=true",
    "",
  ];
  const entry =
    !owned && repair ? existing.replace(/^Icon=[^\r\n]*/m, () => "Icon=" + desktopValue(icon)) : fields.join("\n");
  if (!existsSync(icon) || existing !== entry) {
    mkdirSync(iconFolder, { recursive: true });
    copyFileSync(logo, icon);
    if (existing !== undefined && readFileSync(file, "utf8") !== existing) return;
    writeDesktop(appsDir, file, entry, existing !== undefined);
  }
  if (!owned) writeFileSync(answered, "");
}
