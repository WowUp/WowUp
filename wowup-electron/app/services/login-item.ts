import { app, Settings } from "electron";
import { isAbsolute } from "path";

import * as platform from "../platform";
import { AppImageAutoLaunch } from "./appimage-autostart";

interface AutoLauncher {
  enable: () => void | Promise<void>;
  disable: () => void | Promise<void>;
}

type AutoLaunchCtor = new (options: { name: string; isHidden: boolean }) => AutoLauncher;

/**
 * Start with the system. Windows and macOS use Electron's login item; Linux has none, so it writes an
 * autostart entry: through AppImageAutoLaunch when running as an AppImage, else through auto-launch.
 */
export async function setLoginItemSettings(settings: Settings): Promise<void> {
  if (!platform.isLinux) {
    app.setLoginItemSettings(settings);
    return;
  }

  const options = { name: "WowUp", isHidden: settings.openAsHidden === true };
  const appImagePath = process.env.APPIMAGE;
  // auto-launch ships no types
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AutoLaunch = require("auto-launch") as AutoLaunchCtor;
  const launcher: AutoLauncher =
    appImagePath && isAbsolute(appImagePath) ? new AppImageAutoLaunch(appImagePath, options) : new AutoLaunch(options);

  if (settings.openAtLogin) {
    await launcher.enable();
  } else {
    await launcher.disable();
  }
}
