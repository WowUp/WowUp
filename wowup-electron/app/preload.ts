// Must stay first: lets the externals below resolve when the bundle lives outside the install directory
import "./preload-node-path";

import { contextBridge, ipcRenderer, shell } from "electron";
import * as log from "electron-log/renderer";

import type { PreloadGlobals } from "../src/common/wowup";
import { createIpcBridge } from "./ipc-bridge";

if (!process.isMainFrame) {
  throw new Error("Preload scripts should not be running in a subframe");
}

function getArg(argKey: string): string {
  for (const arg of process.argv) {
    const [key, val] = arg.split("=");
    if (key === `--${argKey}`) {
      return val;
    }
  }

  throw new Error(`Arg not found: ${argKey}`);
}

/** Everything the page gets. It has to survive `contextBridge`: plain values and functions only. */
function createGlobals(): PreloadGlobals {
  /* eslint-disable @typescript-eslint/no-unsafe-argument */
  return {
    log: {
      debug: (...args) => log.debug(...args),
      info: (...args) => log.info(...args),
      warn: (...args) => log.warn(...args),
      error: (...args) => log.error(...args),
    },
    baseBgColor: getArg("base-bg-color"),
    installId: getArg("install-id"),
    platform: process.platform,
    isPortable: !!process.env.PORTABLE_EXECUTABLE_DIR,
    wowup: {
      ...createIpcBridge(ipcRenderer),
      openExternal: (url) => shell.openExternal(url),
    },
  };
  /* eslint-enable @typescript-eslint/no-unsafe-argument */
}

window.addEventListener("auxclick", (event) => {
  event.preventDefault();
});

try {
  if (window.opener === null) {
    const globals = createGlobals();
    if (process.contextIsolated) {
      for (const [key, value] of Object.entries(globals)) {
        contextBridge.exposeInMainWorld(key, value);
      }
    } else {
      // contextBridge throws without context isolation
      Object.assign(window, globals);
    }
  } else {
    console.log("HAS OPENER");
  }
} catch (e) {
  log.error(e);
}
