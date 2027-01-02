import { dialog } from "electron";
import { app, BrowserWindow, BrowserWindowConstructorOptions, powerMonitor } from "electron";
import * as log from "electron-log/main";
import { find } from "lodash";
import minimist = require("minimist");
import { arch as osArch, release as osRelease, type as osType } from "os";
import { basename, join } from "path";
import { pathToFileURL } from "url";
import { inspect } from "util";

import {
  APP_USER_MODEL_ID,
  APP_USER_MODEL_ID_CF,
  COLLAPSE_TO_TRAY_PREFERENCE_KEY,
  CURRENT_THEME_KEY,
  DEFAULT_BG_COLOR,
  DEFAULT_LIGHT_BG_COLOR,
  DISABLE_IPV6_PREFERENCE_KEY,
  IPC_CUSTOM_PROTOCOL_RECEIVED,
  IPC_POWER_MONITOR_LOCK,
  IPC_POWER_MONITOR_RESUME,
  IPC_POWER_MONITOR_SUSPEND,
  IPC_POWER_MONITOR_UNLOCK,
  IPC_PUSH_NOTIFICATION,
  IPC_WINDOW_ENTER_FULLSCREEN,
  IPC_WINDOW_LEAVE_FULLSCREEN,
  IPC_WINDOW_MAXIMIZED,
  IPC_WINDOW_MINIMIZED,
  IPC_WINDOW_UNMAXIMIZED,
  START_MINIMIZED_PREFERENCE_KEY,
  START_WITH_SYSTEM_PREFERENCE_KEY,
  USE_HARDWARE_ACCELERATION_PREFERENCE_KEY,
  WINDOW_DEFAULT_HEIGHT,
  WINDOW_DEFAULT_WIDTH,
  WINDOW_MIN_HEIGHT,
  WINDOW_MIN_WIDTH,
  WOWUP_LOGO_FILENAME,
  WOWUP_LOGO_FILENAME_CF,
} from "../src/common/constants";
import { AppOptions, MenuConfig } from "../src/common/wowup/models";
import { createAppMenu } from "./app-menu";
import { appUpdater } from "./app-updater";
import { wagoHandler } from "./wago-handler";
import { setPendingOpenUrl } from "./pending-open-urls";
import * as platform from "./platform";
import { initializeDefaultPreferences, getInstallId } from "./preferences";
import { PUSH_NOTIFICATION_EVENT, pushEvents } from "./push";
import { getAddonStore, getPreferenceStore, getSensitiveStore, initializeStoreIpcHandlers } from "./stores";
import { registerControllers } from "./controllers";
import * as windowState from "./window-state";
import { getShell } from "../../wowup-shell/contract/shell-api";
import { getAssetPath, getBundleDir, getPreloadPath, getRendererIndexPath } from "./bundle-paths";

import { validateGpuCache } from "./utils/gpu-cache-buster";
import { AppEnv } from "./env/environment";
import { offerAppImageMenu } from "./services/appimage-menu";

// Started by the wowup-shell bootstrap, which has already set up logging, taken the single instance lock and
// registered the protocol handler.
const shell = getShell();
const LOG_PATH = shell.logPath;
log.info("Main starting");
log.info(`Electron: ${process.versions.electron}`);
log.info("process.versions", process.versions);
log.info(`BinaryPath: ${app.getPath("exe")}`);
log.info("ExecPath", process.execPath);
log.info("Args", process.argv);
log.info(`Log path: ${LOG_PATH}`);
log.info(`App flavor: ${AppEnv.buildFlavor}`);

// Overwolf's own logger (enabled via "overwolf.logger" in package.json) mirrors each line to the main
// process console prefixed with "|ow-electron|", and its own log file is truncated on every launch.
// Route those lines into main.log so a single log covers both. Lines from before this point only
// exist in <appData>/ow-electron/<uid>/logs/ow-electron.log.
if (AppEnv.buildFlavor === "ow") {
  const owLog = log.scope("ow");
  const levels = { log: "info", info: "info", warn: "warn", error: "error" } as const;
  for (const level of Object.keys(levels) as Array<keyof typeof levels>) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes("|ow-electron")) {
        owLog[levels[level]](...args.slice(1));
        return;
      }
      original(...args);
    };
  }
}

// ERROR HANDLING SETUP
process.on("uncaughtException", (error) => {
  log.error("uncaughtException", error);
});

process.on("unhandledRejection", (error) => {
  log.error("unhandledRejection", error);
});

// WINDOWS CERTS
if (platform.isWin) {
  require("win-ca");
}

validateGpuCache(app);

// VARIABLES
const startedAt = Date.now();
const argv = minimist(process.argv.slice(1), {
  boolean: ["serve", "hidden"],
}) as AppOptions;
log.info("ARGV", argv);
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;
const USER_AGENT = getUserAgent();
log.info("USER_AGENT", USER_AGENT);

let appIsQuitting = false;
let win: BrowserWindow | null = null;
let loadFailCount = 0;
let appImageMenuChecked = false;

initializeDefaultPreferences();

// The shell holds the single instance lock; focus the running window if the user opens a 2nd time
app.on("second-instance", (evt, args) => {
  log.info(`Second instance detected`, args);
  // Someone tried to run a second instance, we should focus our window.
  if (!win) {
    log.warn("Second instance launched, but no window found");
    return;
  }

  windowState.restoreWindow(win);

  win.focus();

  // Find the first protocol arg if any exist
  const customProtocol = find(args, (arg) => isProtocol(arg));
  if (customProtocol) {
    log.info(`Custom protocol detected: ${customProtocol}`);
    // If we did get a custom protocol notify the app
    win.webContents.send(IPC_CUSTOM_PROTOCOL_RECEIVED, customProtocol);
  } else {
    log.info(`No custom protocol detected`);
  }
});

// APP MENU SETUP
createAppMenu(win);

// Set the app ID so that our notifications work correctly on Windows
app.setAppUserModelId(AppEnv.buildFlavor === "ow" ? APP_USER_MODEL_ID_CF : APP_USER_MODEL_ID);

// HARDWARE ACCELERATION SETUP
if (getPreferenceStore().get(USE_HARDWARE_ACCELERATION_PREFERENCE_KEY) === "false") {
  log.info("Hardware acceleration disabled");
  app.disableHardwareAcceleration();
} else {
  log.info("Hardware acceleration enabled");
}

// Some servers don't supply good CORS headers for us, so we ignore them.
app.commandLine.appendSwitch("disable-features", "HardwareMediaKeyHandling,OutOfBlinkCors");

// NETWORK SETUP
// Some networks have a broken/black-holed IPv6 path that causes addon downloads to fail
// with net::ERR_FAILED even though IPv4 works fine. Let users force IPv4-only networking.
if (getPreferenceStore().get(DISABLE_IPV6_PREFERENCE_KEY) === "true") {
  log.info("IPv6 disabled");
  app.commandLine.appendSwitch("disable-ipv6");
}

function isProtocol(arg: string) {
  return getProtocol(arg) != null;
}

function getProtocol(arg: string) {
  const match = /^([a-z][a-z0-9+\-.]*):/.exec(arg);
  return match !== null && match.length > 1 ? match[1] : null;
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
// Added 400 ms to fix the black background issue while using transparent window. More details at https://github.com/electron/electron/issues/15947
app
  .whenReady()
  .then(() => {
    powerMonitor.on("resume", () => {
      log.info("powerMonitor resume");
      win?.webContents?.send(IPC_POWER_MONITOR_RESUME);
    });

    powerMonitor.on("suspend", () => {
      log.info("powerMonitor suspend");
      win?.webContents?.send(IPC_POWER_MONITOR_SUSPEND);
    });

    powerMonitor.on("lock-screen", () => {
      log.info("powerMonitor lock-screen");
      win?.webContents?.send(IPC_POWER_MONITOR_LOCK);
    });

    powerMonitor.on("unlock-screen", () => {
      log.info("powerMonitor unlock-screen");
      win?.webContents?.send(IPC_POWER_MONITOR_UNLOCK);
    });

    log.info(`App ready: ${Date.now() - startedAt}ms`);
    if (AppEnv.buildFlavor === "ow") {
      log.info(
        `Overwolf log: ${join(app.getPath("userData"), "..", "ow-electron", process.env.OVERWOLF_APP_UID ?? "", "logs")}`,
      );
    }
    createWindow();
  })
  .catch((e) => {
    log.error("whenready failed", e);
  });

app.on("before-quit", () => {
  windowState.saveWindowConfig(win);
  win = null;
  appIsQuitting = true;
  appUpdater?.dispose();
});

// Quit when all windows are closed.
app.on("window-all-closed", () => {
  // On OS X it is common for applications and their menu bar
  // to stay active until the user quits explicitly with Cmd + Q
  // if (process.platform !== "darwin") {
  app.quit();
  // }
});

app.on("activate", () => {
  void onActivate();
});

app.on("child-process-gone", (e, details) => {
  log.warn("child-process-gone", inspect(details));
  if (details.reason === "crashed") {
    onChildProcessCrashed(details);
  } else if (details.reason === "killed") {
    app.quit();
  }
});

// See https://www.electronjs.org/docs/api/app#event-open-url-macos
if (platform.isMac) {
  app.on("open-url", (evt, url) => {
    log.info(`Open url received ${url}`);

    // If we did get a custom protocol notify the app
    if (isProtocol(url)) {
      evt.preventDefault();
      log.info(`Custom protocol detected: ${url}`);
      win?.webContents.send(IPC_CUSTOM_PROTOCOL_RECEIVED, url);
      setPendingOpenUrl(url);
    }
  });
}

let lastCrash = 0;

const crashMap = new Map<string, number>();
const exitOnCrashServices = ["network.mojom.NetworkService"];
/** If a particular child process crashes too many times, notify the user and exit the app to attempt preventing softlock of system */
function onChildProcessCrashed(details: Electron.Details) {
  if (typeof details.serviceName !== "string") {
    return;
  }
  if (!exitOnCrashServices.includes(details.serviceName)) {
    return;
  }

  let ct = crashMap.get(details.serviceName) ?? 0;
  ct += 1;
  crashMap.set(details.serviceName, ct);

  if (ct >= 3) {
    dialog.showErrorBox(
      "Child Process Failure",
      `Child process ${details.serviceName} has crashed too many times, app will now exit`,
    );
    app.quit();
  }
}

function createWindow(): BrowserWindow {
  if (win) {
    win.destroy();
  }

  // Main object for managing window state
  // Initialize with a window name and default size

  const windowOptions: BrowserWindowConstructorOptions = {
    width: WINDOW_DEFAULT_WIDTH,
    height: WINDOW_DEFAULT_HEIGHT,
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    transparent: false,
    resizable: true,
    backgroundColor: getBackgroundColor(),
    title: "WowUp" + (AppEnv.buildFlavor === "ow" ? " CF" : ""),
    titleBarStyle: "hidden",
    webPreferences: {
      preload: getPreloadPath(),
      nodeIntegration: true,
      contextIsolation: false,
      allowRunningInsecureContent: argv.serve,
      webSecurity: false,
      additionalArguments: [
        `--log-path=${LOG_PATH}`,
        `--user-data-path=${app.getPath("userData")}`,
        `--base-bg-color=${getBackgroundColor()}`,
        `--install-id=${getInstallId()}`,
      ],
      webviewTag: true,
    },
    show: false,
  };

  if (platform.isWin || platform.isLinux) {
    windowOptions.frame = false;
  }

  const logo = getAssetPath(AppEnv.buildFlavor === "ow" ? WOWUP_LOGO_FILENAME_CF : WOWUP_LOGO_FILENAME);
  if (platform.isLinux) {
    windowOptions.icon = logo;
  }

  windowState.applyWindowBoundsToConfig(windowOptions);

  // Create the browser window.
  const window = new BrowserWindow(windowOptions);
  win = window;

  function offerLauncher({ message, add, skip }: MenuConfig["appImagePrompt"]): void {
    if (appImageMenuChecked) return;
    appImageMenuChecked = true;
    const name = AppEnv.buildFlavor === "ow" ? "WowUp-CF" : "WowUp";
    void offerAppImageMenu(basename(process.execPath), app.getPath("userData"), logo, async () => {
      const { response } = await dialog.showMessageBox(window, {
        type: "question",
        title: name,
        message,
        buttons: [add, skip],
        defaultId: 1,
        cancelId: 1,
      });
      return response === 0;
    }).catch((err) => log.warn("Could not register the AppImage launcher", err));
  }

  windowState.trackWindowPlacement(win);

  windowState.restoreMainWindowBounds(win);

  appUpdater.init(win);

  initializeStoreIpcHandlers();
  registerControllers({
    window: win,
    onMenuReady: ({ appImagePrompt }) => {
      if (!platform.isLinux || !app.isPackaged) return;
      // Translated menu labels can arrive before or after the first visible window.
      if (window.isVisible()) offerLauncher(appImagePrompt);
      else window.once("show", () => offerLauncher(appImagePrompt));
    },
    addonStore: getAddonStore(),
    preferenceStore: getPreferenceStore(),
    sensitiveStore: getSensitiveStore(),
  });

  if (AppEnv.buildFlavor === "wago") {
    wagoHandler.initialize(win);
  }

  pushEvents.on(PUSH_NOTIFICATION_EVENT, (data) => {
    win?.webContents.send(IPC_PUSH_NOTIFICATION, data);
  });

  win.on("blur", () => {
    win?.webContents.send("blur");
  });

  win.on("focus", () => {
    win?.webContents.send("focus");
  });

  win.webContents.userAgent = USER_AGENT;
  win.webContents.setAudioMuted(true);

  win.webContents.on("will-attach-webview", (evt, webPreferences) => {
    log.debug("will-attach-webview");

    webPreferences.additionalArguments = [`--log-path=${LOG_PATH}`];
    webPreferences.contextIsolation = true;
    webPreferences.plugins = false;
    webPreferences.webgl = false;
  });

  win.webContents.on("did-attach-webview", (evt, webContents) => {
    webContents.session.setUserAgent(webContents.userAgent);

    webContents.on("preload-error", (evt, path, e) => {
      log.error("[webview] preload-error", e.message);
    });

    webContents.on("did-fail-provisional-load", (evt) => {
      log.error("[webview] did-fail-provisional-load", evt);
    });

    webContents.session.setPermissionRequestHandler((contents, permission, callback) => {
      log.warn("[webview] setPermissionRequestHandler", permission);
      return callback(false);
    });

    webContents.session.setPermissionCheckHandler((contents, permission) => {
      if (["background-sync"].includes(permission)) {
        return true;
      }
      return false;
    });

    // webview allowpopups must be enabled for any link to work
    // https://www.electronjs.org/docs/latest/api/webview-tag#allowpopups
    webContents.setWindowOpenHandler((details) => {
      log.debug("[webview] setWindowOpenHandler");
      win?.webContents.send("webview-new-window", details); // forward this new window to the app for processing
      return { action: "deny" };
    });
  });

  win.webContents.on("zoom-changed", (zoomDirection) => {
    win?.webContents?.send("zoom-changed", zoomDirection);
  });

  // See https://www.electronjs.org/docs/api/web-contents#event-render-process-gone
  win.webContents.on("render-process-gone", (evt, details) => {
    log.error("webContents render-process-gone");
    log.error(details);

    // If something killed the process, quit
    if (details.reason === "killed") {
      win?.destroy();
      app.quit();
      return;
    }

    // If process crashes too quickly, kill the app
    const crashTime = Date.now();
    if (crashTime - lastCrash < 5000) {
      log.error("Crash loop detected");
      win?.destroy();
      app.quit();
      return;
    }

    lastCrash = crashTime;
    log.info("Restarting main window");
  });

  // See https://www.electronjs.org/docs/api/web-contents#event-unresponsive
  win.webContents.on("unresponsive", () => {
    log.error("webContents unresponsive");
  });

  // See https://www.electronjs.org/docs/api/web-contents#event-responsive
  win.webContents.on("responsive", () => {
    log.error("webContents responsive");
  });

  win.once("ready-to-show", () => {
    shell.markHealthy();

    win?.webContents.session.setPermissionRequestHandler((contents, permission, callback) => {
      return callback(false);
    });

    win?.webContents.session.setPermissionCheckHandler(() => {
      return false;
    });

    if (canStartHidden()) {
      return;
    }

    win?.show();
  });

  win.once("show", () => {
    // win.webContents.openDevTools();

    if (windowState.wasMaximized()) {
      win?.maximize();
    }

    if (windowState.wasFullScreen()) {
      win?.setFullScreen(true);
    }

    appUpdater.checkForUpdates().catch((e) => console.error(e));
  });

  if (platform.isLinux || platform.isWin) {
    win.on("close", () => {
      if (win === null) {
        return;
      }

      windowState.saveWindowConfig(win);
    });
  }

  win.on("close", (e) => {
    if (appIsQuitting || getPreferenceStore().get(COLLAPSE_TO_TRAY_PREFERENCE_KEY) !== "true") {
      pushEvents.removeAllListeners(PUSH_NOTIFICATION_EVENT);
      return;
    }
    e.preventDefault();
    win?.hide();
    win?.setSkipTaskbar(true);

    if (platform.isMac) {
      app.setBadgeCount(0);
      app.dock?.hide();
    }
  });

  win.once("closed", () => {
    win = null;
  });

  win.on("maximize", () => {
    windowState.saveWindowConfig(win);
    win?.webContents?.send(IPC_WINDOW_MAXIMIZED);
  });

  win.on("unmaximize", () => {
    win?.webContents?.send(IPC_WINDOW_UNMAXIMIZED);
  });

  win.on("minimize", () => {
    win?.webContents?.send(IPC_WINDOW_MINIMIZED);
  });

  win.on("enter-full-screen", () => {
    win?.webContents?.send(IPC_WINDOW_ENTER_FULLSCREEN);
  });

  win.on("leave-full-screen", () => {
    win?.webContents?.send(IPC_WINDOW_LEAVE_FULLSCREEN);
  });

  win.webContents.on("did-fail-load", () => {
    log.info("did-fail-load");
    // When serving, the dev server is usually still compiling on the first load. Keep retrying it rather
    // than falling back to dist/, which is a stale build that may not match the main process.
    const maxLoadFails = argv.serve ? 60 : 5;
    if (loadFailCount < maxLoadFails) {
      loadFailCount += 1;
      if (argv.serve) {
        setTimeout(() => loadServeUrl(win), 2000);
      } else {
        loadMainUrl(win).catch((e) => log.error(e));
      }
    } else {
      log.error(`Failed to load too many times, exiting`);
      app.quit();
    }
  });

  log.info(`Loading app URL: ${Date.now() - startedAt}ms`);
  if (argv.serve) {
    // A main.js change relaunches the app with the same executable (electron or ow-electron) and switches
    // (--serve, the shell's --bundle-dir); electron-reload would otherwise pass only the app path
    require("electron-reload")(getBundleDir(), {
      electron: process.execPath,
      appArgv: process.argv.slice(1).filter((arg) => arg.startsWith("--")),
    });
    loadServeUrl(win);
  } else {
    loadMainUrl(win).catch((e) => log.error(e));
  }

  return win;
}

function loadServeUrl(window: BrowserWindow | null): void {
  if (window === null || window.isDestroyed()) {
    return;
  }

  window.loadURL("http://localhost:4200").catch((e) => log.error(e));
}

async function loadMainUrl(window: BrowserWindow | null): Promise<void> {
  if (window === null) {
    return;
  }

  const url = pathToFileURL(getRendererIndexPath());
  return await window?.loadURL(url.toString());
}

async function onActivate() {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (platform.isMac) {
    await app.dock?.show();
    win?.show();
  }

  if (win === null) {
    createWindow();
  }
}

function getBackgroundColor() {
  const savedTheme = getPreferenceStore().get(CURRENT_THEME_KEY) as string | undefined;
  return savedTheme && savedTheme.indexOf("light") !== -1 ? DEFAULT_LIGHT_BG_COLOR : DEFAULT_BG_COLOR;
}

function canStartHidden() {
  const prefStore = getPreferenceStore();
  const systemStart = prefStore?.get(START_WITH_SYSTEM_PREFERENCE_KEY) as string | undefined;
  const startMin = prefStore?.get(START_MINIMIZED_PREFERENCE_KEY) as string | undefined;

  console.log(`START_WITH_SYSTEM_PREFERENCE_KEY: ${systemStart}`);
  console.log(`START_MINIMIZED_PREFERENCE_KEY: ${startMin}`);

  const loginItems = app.getLoginItemSettings();
  if (Array.isArray(loginItems?.launchItems)) {
    loginItems?.launchItems.forEach((li) => {
      console.log(`launchItem: ${li.name} args -> ${li.args.join(",")}`);
    });
  }
  return argv.hidden || loginItems.wasOpenedAsHidden;
}

function getUserAgent() {
  const portableStr = isPortable ? " portable;" : "";
  return `WowUp-Client/${shell.bundle.version} (${osType()}; ${osRelease()}; ${osArch()}; ${AppEnv.buildFlavor === "ow" ? "CF;" : ""} ${portableStr} +https://wowup.io)`;
}
