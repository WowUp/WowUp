import { Addon, WowInstallation } from "wowup-lib-core";

import { isAddonCompatibleWithInstallation, needsUpdate } from "../../../src/common/addons/update-rules";
import { InstalledAddonFile, QueueInstallRequest } from "../../../src/common/models/addon-install";
import { AddonVersionMismatch, AutoUpdateResult } from "../../../src/common/models/addon-update";

export interface AddonUpdateServiceDeps {
  /** Check every installation's addons for updates, sharing a sync already running */
  syncAll: () => Promise<void>;
  getAutoUpdateAddons: () => Addon[];
  /** Re-read the game version of every installation from Battle.net and save them */
  refreshGameVersions: () => Promise<unknown>;
  getInstallations: () => WowInstallation[];
  install: (request: QueueInstallRequest) => Promise<InstalledAddonFile>;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

/** Updates the addons set to update on their own, and finds the updates an installation is too old for */
export class AddonUpdateService {
  private _activeRun: Promise<AutoUpdateResult> | undefined;

  public constructor(private readonly deps: AddonUpdateServiceDeps) {}

  /**
   * Sync, then update every addon that has auto update on, except those made for a newer game version
   * than their installation runs. A failed sync or update never stops the rest. Resolves when the last
   * update is done; a call while a run is going shares that run.
   */
  public runAutoUpdates(): Promise<AutoUpdateResult> {
    if (this._activeRun === undefined) {
      this._activeRun = this.run().finally(() => {
        this._activeRun = undefined;
      });
    }
    return this._activeRun;
  }

  /**
   * The addons whose update targets a newer game version than their installation runs right now. Fails
   * open: an addon is only listed when both versions are known, see `isAddonCompatibleWithInstallation`.
   */
  public async findGameVersionMismatches(addons: Addon[]): Promise<AddonVersionMismatch[]> {
    // An installation can be patched at any time, so never decide on the version saved earlier
    try {
      await this.deps.refreshGameVersions();
    } catch (e) {
      this.deps.log.error("[AddonUpdate] failed to refresh game versions", e);
    }

    const installations = this.deps.getInstallations();
    return addons.flatMap((addon) => {
      const installation = installations.find((inst) => inst.id === addon.installationId);
      return installation && !isAddonCompatibleWithInstallation(addon.gameVersion, installation)
        ? [{ addon, installation }]
        : [];
    });
  }

  private async run(): Promise<AutoUpdateResult> {
    try {
      await this.deps.syncAll();
    } catch (e) {
      this.deps.log.error("[AddonUpdate] sync failed", e);
    }

    const addons = this.deps.getAutoUpdateAddons().filter((addon) => needsUpdate(addon));
    const mismatches = await this.findGameVersionMismatches(addons);
    const skipped = mismatches.map((mismatch) => mismatch.addon);
    const ready = addons.filter((addon) => !skipped.includes(addon));

    const results = await Promise.all(
      ready.map(async (addon) => {
        try {
          return (await this.deps.install({ addon, installType: "update" })).addon;
        } catch {
          // The queue has logged and reported it
          return undefined;
        }
      }),
    );
    const updated = results.filter((addon): addon is Addon => addon !== undefined);

    this.deps.log.info(
      `[AddonUpdate] auto update: ${updated.length} updated, ${skipped.length} held back, ${ready.length - updated.length} failed`,
    );
    return { updated, skipped };
  }
}
