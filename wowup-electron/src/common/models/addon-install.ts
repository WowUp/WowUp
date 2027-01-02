import { Addon, AddonDependency } from "wowup-lib-core";

/**
 * Download an addon from its provider and install it over whatever version is in its AddOns folder.
 * A failed download is retried up to 3 times, re-syncing the addon in between for a fresh url.
 */
export interface InstallAddonRequest {
  /** The addon as the provider describes the version being installed */
  addon: Addon;
  /** The addon being replaced, when switching an addon to another provider */
  originalAddon?: Addon;
}

/** Install a downloaded addon zip over whatever version of the addon is in its AddOns folder */
export interface InstallAddonFileRequest {
  /** The addon as the provider describes the version being installed */
  addon: Addon;
  /** The downloaded zip. Main deletes it once the install is over, whether or not it worked. */
  zipFilePath: string;
  /** The addon being replaced, when switching an addon to another provider */
  originalAddon?: Addon;
  /** The provider's `forceIgnore`: its addons never update on their own */
  forceIgnore: boolean;
  /** The providers this build has, for deciding which external ids are kept */
  providerNames: string[];
}

export interface InstalledAddonFile {
  /** The addon as saved */
  addon: Addon;
  /** Unknown addons dropped because the install now owns their folders */
  removedAddons: Addon[];
}

/** "retry": a download failed and is tried again shortly */
export type AddonInstallPhase = "downloading" | "retry" | "backingUp" | "installing";

export type AddonInstallType = "install" | "update";

/** Queue an addon to be installed, followed by the required dependencies it is missing */
export interface QueueInstallRequest extends InstallAddonRequest {
  installType: AddonInstallType;
  /** Save the addon as it is queued, so a failed install leaves it there to be retried */
  saveFirst?: boolean;
}

/** "resolving" from the moment the parent is queued until its dependencies have been looked up */
export type DependencyInstallPhase = "resolving" | "installing" | "complete";

/** How the required dependencies an install pulled in are doing; `addon` is the parent */
export interface AddonDependencyInstallEvent {
  type: "dependencies";
  addon: Addon;
  state: DependencyInstallPhase;
  total: number;
  completed: number;
}

/**
 * Sent on IPC_ADDON_INSTALL_EVENT for every queued install, including the dependencies main queues by
 * itself. They carry the whole addon because the page may never have seen it.
 */
export type AddonInstallEvent =
  | { type: "pending"; addon: Addon; installType: AddonInstallType }
  | { type: "phase"; addon: Addon; installType: AddonInstallType; phase: AddonInstallPhase }
  /** `addon` is the addon as saved, `removedAddons` as in `InstalledAddonFile` */
  | { type: "complete"; addon: Addon; installType: AddonInstallType; removedAddons: Addon[] }
  | { type: "error"; addon: Addon; installType: AddonInstallType; message: string }
  | AddonDependencyInstallEvent;

export interface AddonDependencyDetailsRequest {
  dependencies: AddonDependency[];
  /** The parent addon's provider, which its dependencies come from too */
  providerName: string;
  installationId: string;
}

export interface AddonDependencyDetail {
  externalAddonId: string;
  name: string;
  installed: boolean;
}

export interface RemoveAddonRequest {
  /** Main removes its saved copy when it has one, so the folders removed are the ones last saved */
  addon: Addon;
  /** Also remove the addons this one depends on, found by their external id with the same provider */
  removeDependencies: boolean;
  /** False to forget the addon but leave its folders on disk */
  removeDirectories: boolean;
}

export interface RemovedAddons {
  /** Every addon removed, the requested one first, then any dependencies */
  removedAddons: Addon[];
}

/** Swap an installed addon for the same one from another provider */
export interface SetAddonProviderRequest {
  /** The addon to replace */
  addonId: string;
  /** Its id with the new provider */
  externalId: string;
  providerName: string;
}

/** Add one provider id to a saved addon's external ids */
export interface AddExternalIdRequest {
  addonId: string;
  providerName: string;
  externalId: string;
}
