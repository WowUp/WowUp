import type { IpcRenderer } from "electron";

import type { WowUpIpcBridge } from "../src/common/wowup";

/**
 * The ipc functions the preload hands to the page. Nothing here may depend on a function keeping its identity:
 * `contextBridge` gives the preload a new proxy each time the page passes one, so a listener is removed with the
 * function that adding it returned. Listeners never get the ipc event, whose `sender` doesn't belong in the page.
 */
export function createIpcBridge(
  ipcRenderer: Pick<IpcRenderer, "on" | "once" | "off" | "send" | "invoke">,
): WowUpIpcBridge {
  /* eslint-disable @typescript-eslint/no-unsafe-argument */
  return {
    rendererOn: (channel, listener) => {
      const wrapped = (_evt: unknown, ...args: any[]) => listener(...args);
      ipcRenderer.on(channel, wrapped);
      return () => {
        ipcRenderer.off(channel, wrapped);
      };
    },
    rendererOnce: (channel, listener) => {
      const wrapped = (_evt: unknown, ...args: any[]) => listener(...args);
      ipcRenderer.once(channel, wrapped);
      return () => {
        ipcRenderer.off(channel, wrapped);
      };
    },
    rendererSend: (channel, ...args) => ipcRenderer.send(channel, ...args),
    rendererInvoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  };
  /* eslint-enable @typescript-eslint/no-unsafe-argument */
}
