import { Addon, AddonProvider, Toc, WowInstallation } from "wowup-lib-core";

import { containsOwnExternalId, setExternalIds } from "../../../src/common/addons/addon-rules";
import { ADDON_PROVIDER_HUB, ADDON_PROVIDER_HUB_LEGACY } from "../../../src/common/constants";
import { AddonRepository } from "./addon-repository";
import { findPrimaryToc } from "./primary-toc";

interface MaintenanceProviders {
  getProvider(providerName: string): AddonProvider | undefined;
  getProviderNames(): string[];
}

export interface AddonMaintenanceDeps {
  repository: AddonRepository;
  getInstallations: () => WowInstallation[];
  /** Undefined until the renderer has sent the providers' config */
  getProviders: () => MaintenanceProviders | undefined;
  /** Match the installation's folders again without saving the result */
  scan: (installationId: string) => Promise<Addon[]>;
  /** The toc each of these addon folders loads on the installation's client */
  getTocs: (installationId: string, folderNames: string[]) => Promise<Toc[]>;
  appVersion: string;
  /** The app version whose migration last finished */
  getMigratedVersion: () => unknown;
  setMigratedVersion: (version: string) => void;
  /** Addons forgotten because their installation is gone */
  onRemoved: (addons: Addon[]) => void;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
}

/**
 * Keeps the saved addons usable: brings the ones an older version saved up to date, fills in fields that
 * are missing, and forgets those whose installation is gone. Never touches the addon folders.
 *
 * What takes time is worked out first and then applied to the addons as saved by then, with nothing
 * awaited in between, so a setting changed or an update installed meanwhile is never undone.
 */
export class AddonMaintenanceService {
  public constructor(private readonly deps: AddonMaintenanceDeps) {}

  /** Whether `runStartup` is going to migrate, which can take a while: it scans every installation */
  public needsMigration(): boolean {
    return this.deps.getMigratedVersion() !== this.deps.appVersion && this.deps.getInstallations().length > 0;
  }

  /** What every app start does, once the providers are there. A part that fails is logged and never stops the rest. */
  public async runStartup(): Promise<void> {
    try {
      this.removeOrphans();
    } catch (e) {
      this.deps.log.error("[AddonMaintenance] orphan cleanup failed", e);
    }

    try {
      await this.migrate();
    } catch (e) {
      this.deps.log.error("[AddonMaintenance] migration failed", e);
    }

    try {
      await this.backfill();
    } catch (e) {
      this.deps.log.error("[AddonMaintenance] backfill failed", e);
    }
  }

  /**
   * Forget the addons of installations that are no longer there. Does nothing without any installation:
   * that is also what a list that failed to load looks like, and every addon would be dropped.
   */
  public removeOrphans(): void {
    const installationIds = new Set(this.deps.getInstallations().map((installation) => installation.id));
    if (installationIds.size === 0) {
      return;
    }

    this.forget(
      this.deps.repository
        .getAll()
        .filter((addon) => !addon.installationId || !installationIds.has(addon.installationId)),
    );
  }

  /** The user removed this installation, so unlike `removeOrphans` this doesn't mind it being the last one */
  public forgetInstallation(installationId: string): void {
    try {
      this.forget(this.deps.repository.getAllForInstallation(installationId));
    } catch (e) {
      // The installation is gone all the same, and the next start cleans up after it
      this.deps.log.error("[AddonMaintenance] failed to forget an installation's addons", e);
    }
  }

  private forget(addons: Addon[]): void {
    if (addons.length === 0) {
      return;
    }

    this.deps.log.info(
      `[AddonMaintenance] forgetting ${addons.length} addons without an installation: ${addons.map((a) => a.name).join(", ")}`,
    );
    this.deps.repository.removeByIds(addons.map((addon) => addon.id));
    this.deps.onRemoved(addons);
  }

  /** Once per app version. One that failed anywhere runs again on the next start. */
  private async migrate(): Promise<void> {
    if (!this.needsMigration()) {
      return;
    }

    let failed = false;
    for (const installation of this.deps.getInstallations()) {
      try {
        await this.migrateInstallation(installation);
      } catch (e) {
        failed = true;
        this.deps.log.error(`[AddonMaintenance] failed to migrate ${installation.displayName}`, e);
      }
    }

    if (!failed) {
      this.deps.setMigratedVersion(this.deps.appVersion);
    }
  }

  private async migrateInstallation(installation: WowInstallation): Promise<void> {
    const before = this.deps.repository.getAllForInstallation(installation.id);
    if (!before.some((addon) => this.isOutdated(addon))) {
      this.deps.log.info(`[AddonMaintenance] ${installation.displayName}: nothing to migrate`);
      return;
    }

    this.deps.repository.saveAll(before.filter((addon) => updateOldFields(addon)));
    if (!before.some((addon) => this.isOutdated(addon))) {
      this.deps.log.info(`[AddonMaintenance] ${installation.displayName}: migrated without a scan`);
      return;
    }

    const scanned = await this.deps.scan(installation.id);

    const saved = this.deps.repository.getByIds(before.map((addon) => addon.id));
    const migrated: Addon[] = [];
    for (const { id, installedAt } of before) {
      const addon = saved.get(id ?? "");
      // Installed again during the scan, which makes the saved release newer than the scanned one
      if (!addon || addon.installedAt !== installedAt) {
        continue;
      }

      const match = scanned.find((s) => s.externalId === addon.externalId && s.providerName === addon.providerName);
      if (!match) {
        this.deps.log.info(`[AddonMaintenance] '${addon.name}' was not found by the scan`);
        continue;
      }

      addon.installedExternalReleaseId = match.externalLatestReleaseId;
      addon.externalChannel = match.externalChannel;
      addon.installedFolderList = addon.installedFolderList ?? match.installedFolderList;
      migrated.push(addon);
    }
    this.deps.repository.saveAll(migrated);
    this.deps.log.info(`[AddonMaintenance] ${installation.displayName}: migrated ${migrated.length} addons`);
  }

  private isOutdated(addon: Addon): boolean {
    return (
      hasOldFields(addon) ||
      !addon.installedFolderList ||
      !addon.externalChannel ||
      this.deps
        .getProviders()
        ?.getProvider(addon.providerName ?? "")
        ?.shouldMigrate(addon) === true
    );
  }

  /** Fill in the folder list, and the provider ids the addon's tocs name */
  private async backfill(): Promise<void> {
    const providers = this.deps.getProviders();
    if (!providers) {
      throw new Error("Addon providers are not initialized");
    }

    const installationIds = new Set(this.deps.getInstallations().map((installation) => installation.id));
    const addons = this.deps.repository.getAll().filter((addon) => installationIds.has(addon.installationId ?? ""));

    const tocs = new Map<string, Toc>();
    for (const addon of addons.filter((a) => !containsOwnExternalId(a))) {
      try {
        const primaryToc = findPrimaryToc(await this.deps.getTocs(addon.installationId ?? "", getFolderList(addon)));
        if (primaryToc && addon.id) {
          tocs.set(addon.id, primaryToc);
        }
      } catch (e) {
        this.deps.log.warn(`[AddonMaintenance] failed to read the tocs of '${addon.name}'`, e);
      }
    }

    const providerNames = new Set(providers.getProviderNames());
    const changed: Addon[] = [];
    for (const addon of this.deps.repository.getByIds(addons.map((a) => a.id)).values()) {
      const before = JSON.stringify([addon.installedFolderList, addon.externalIds]);
      addon.installedFolderList = getFolderList(addon);
      if (!containsOwnExternalId(addon)) {
        setExternalIds(addon, tocs.get(addon.id ?? ""), providerNames);
      }

      // Some never get an id of their own (unknown addons), don't save those again on every start
      if (JSON.stringify([addon.installedFolderList, addon.externalIds]) !== before) {
        changed.push(addon);
      }
    }

    this.deps.repository.saveAll(changed);
    if (changed.length > 0) {
      this.deps.log.info(`[AddonMaintenance] filled in missing fields of ${changed.length} addons`);
    }
  }
}

/** Older versions saved the folders as one comma separated string */
function getFolderList(addon: Addon): string[] {
  return addon.installedFolderList ?? (addon.installedFolders ? addon.installedFolders.split(",") : []);
}

/** Fields an older version saved differently, and that can be put right without a scan */
function hasOldFields(addon: Addon): boolean {
  return (
    typeof addon.gameVersion === "string" ||
    typeof addon.autoUpdateNotificationsEnabled === "undefined" ||
    addon.providerName === ADDON_PROVIDER_HUB_LEGACY
  );
}

/** @returns whether anything had to change */
function updateOldFields(addon: Addon): boolean {
  if (!hasOldFields(addon)) {
    return false;
  }

  if (typeof addon.gameVersion === "string") {
    addon.gameVersion = [addon.gameVersion];
  }
  addon.autoUpdateNotificationsEnabled = addon.autoUpdateNotificationsEnabled ?? addon.autoUpdateEnabled ?? false;
  if (addon.providerName === ADDON_PROVIDER_HUB_LEGACY) {
    addon.providerName = ADDON_PROVIDER_HUB;
  }
  return true;
}
