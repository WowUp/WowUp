import { Addon, WowInstallation } from "wowup-lib-core";

export interface AutoUpdateResult {
  /** The addons as saved after their update */
  updated: Addon[];
  /** Addons with an update that was held back because of a game version mismatch */
  skipped: Addon[];
}

/** An addon whose pending update needs a newer game version than its installation currently runs */
export interface AddonVersionMismatch {
  addon: Addon;
  installation: WowInstallation;
}

/** How many addons have an update, ignored ones left out. Sent on IPC_ADDON_UPDATE_COUNTS_EVENT when it changes. */
export interface AddonUpdateCounts {
  total: number;
  /** By installation id, only the installations that have any */
  byInstallation: Record<string, number>;
}
