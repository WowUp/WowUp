import { ipcMain, IpcMainInvokeEvent } from "electron";
import Store = require("electron-store");
import {
  ADDON_STORE_NAME,
  IPC_STORE_GET_OBJECT,
  IPC_STORE_SET_OBJECT,
  PREFERENCE_STORE_NAME,
  SENSITIVE_STORE_NAME,
} from "../src/common/constants";

const addonStore = new Store({ name: ADDON_STORE_NAME });
const preferenceStore = new Store({ name: PREFERENCE_STORE_NAME });
const sensitiveStore = new Store({ name: SENSITIVE_STORE_NAME });

/** The stores the page reads and writes by key. Not the addons, which it reaches only through `AddonController`. */
const pageStores = new Map<string, Store>([
  [PREFERENCE_STORE_NAME, preferenceStore],
  [SENSITIVE_STORE_NAME, sensitiveStore],
]);

function getPageStore(storeName: string): Store {
  const store = pageStores.get(storeName);
  if (!store) {
    throw new Error(`Store not available: ${storeName}`);
  }
  return store;
}

export function getPreferenceStore(): Store {
  return preferenceStore;
}

/** Tokens and keys: the GitHub personal access token, the Wago access key */
export function getSensitiveStore(): Store {
  return sensitiveStore;
}

export function getAddonStore(): Store {
  return addonStore;
}

export function initializeStoreIpcHandlers(): void {
  // Return the store value for a specific key
  ipcMain.handle(IPC_STORE_GET_OBJECT, (evt: IpcMainInvokeEvent, storeName: string, key: string): any =>
    getPageStore(storeName).get(key, undefined),
  );

  // Set the store value for a specific key
  ipcMain.handle(IPC_STORE_SET_OBJECT, (evt: IpcMainInvokeEvent, storeName: string, key: string, value: any): void => {
    const store = getPageStore(storeName);

    let storedVal = value.toString();
    if (typeof value === "object" || Array.isArray(value)) {
      storedVal = value;
    }

    store.set(key, storedVal);
  });
}
