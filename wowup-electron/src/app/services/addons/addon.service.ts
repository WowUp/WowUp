import * as _ from "lodash";

import { BehaviorSubject, firstValueFrom, forkJoin, from, Observable, of, Subject } from "rxjs";
import { catchError, filter, first, map, switchMap } from "rxjs/operators";
import { v4 as uuidv4 } from "uuid";

import { Injectable } from "@angular/core";

import {
  ADDON_PROVIDER_CURSEFORGE,
  ADDON_PROVIDER_HUB,
  ADDON_PROVIDER_HUB_LEGACY,
  ERROR_ADDON_ALREADY_INSTALLED,
  USER_ACTION_ADDON_INSTALL,
  USER_ACTION_ADDON_PROTOCOL_SEARCH,
  USER_ACTION_ADDON_SEARCH,
  USER_ACTION_BROWSE_CATEGORY,
} from "../../../common/constants";

import { AddonScanError, AddonSyncError, GenericProviderError } from "../../errors";

import { AddonUpdateEvent } from "../../models/wowup/addon-update-event";
import { AddonVersionMismatch, AutoUpdateResult } from "../../models/wowup/addon-version-mismatch";

import * as AddonUtils from "../../utils/addon.utils";
import { getEnumName, WowInstallation } from "wowup-lib-core";
import * as SearchResults from "../../utils/search-result.utils";

import { AnalyticsService } from "../analytics/analytics.service";

import { AddonStorageService } from "../storage/addon-storage.service";
import { WarcraftInstallationService } from "../warcraft/warcraft-installation.service";
import { WarcraftService } from "../warcraft/warcraft.service";
import { WowUpService } from "../wowup/wowup.service";
import { AddonProviderFactory } from "./addon.provider.factory";
import { AddonSyncApiService } from "../api/addon-sync-api.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";
import { containsOwnExternalId, setExternalIds } from "../../../common/addons/addon-rules";
import { createAddon, getRequiredDependencies } from "../../../common/addons/create-addon";
import { AddonDependencyDetail } from "../../../common/models/addon-install";
import { AddonScanEvent, AddonSyncEvent } from "../../../common/models/addon-scan";
import { reviveProviderError } from "../../addon-providers/remote-addon-provider";
import {
  Addon,
  AddonCategory,
  AddonChannelType,
  AddonDependency,
  AddonProvider,
  AddonSearchResult,
  AddonSearchResultFile,
  ProtocolSearchResult,
  SearchByUrlResult,
  WowClientType,
} from "wowup-lib-core";
import {
  AddonInstallService,
  DependencyInstallEvent,
  DependencyInstallState,
  InstallProgressCallback,
  InstallType,
} from "./addon-install.service";

export { AddonDependencyDetail, DependencyInstallEvent, DependencyInstallState };

export enum ScanUpdateType {
  Start,
  Update,
  Complete,
  Unknown,
}

export interface ScanUpdate {
  type: ScanUpdateType;
  totalCount?: number;
  currentCount?: number;
}

export type AddonActionType = "scan" | "sync";
export interface AddonActionEvent {
  type: AddonActionType;
  addon?: Addon;
}

@Injectable({
  providedIn: "root",
})
export class AddonService {
  private readonly _addonActionSrc = new Subject<AddonActionEvent>();

  private readonly _addonRemovedSrc = new Subject<string>();
  private readonly _scanUpdateSrc = new BehaviorSubject<ScanUpdate>({ type: ScanUpdateType.Unknown });

  private readonly _syncErrorSrc = new Subject<AddonSyncError>();
  private readonly _scanErrorSrc = new Subject<AddonScanError>();
  private readonly _searchErrorSrc = new Subject<GenericProviderError>();

  private readonly _anyUpdatesAvailableSrc = new BehaviorSubject<boolean>(false);
  private readonly _addonProviderChangeSrc = new Subject<AddonProvider>();
  private readonly _syncingSrc = new BehaviorSubject<boolean>(false);

  public readonly addonAction$ = this._addonActionSrc.asObservable();
  public readonly addonInstalled$ = this._addonInstallService.addonInstalled$;
  public readonly addonRemoved$ = this._addonRemovedSrc.asObservable();
  public readonly scanUpdate$ = this._scanUpdateSrc.asObservable();
  public readonly installError$ = this._addonInstallService.installError$;
  public readonly syncError$ = this._syncErrorSrc.asObservable();
  public readonly scanError$ = this._scanErrorSrc.asObservable();
  public readonly searchError$ = this._searchErrorSrc.asObservable();
  public readonly anyUpdatesAvailable$ = this._anyUpdatesAvailableSrc.asObservable();
  public readonly addonProviderChange$ = this._addonProviderChangeSrc.asObservable();
  public readonly syncing$ = this._syncingSrc.asObservable();
  public readonly dependencyInstall$ = this._addonInstallService.dependencyInstall$;
  /** True while any install, or the dependencies one pulled in, is still running */
  public readonly installing$ = this._addonInstallService.installing$;

  public constructor(
    private _addonStorage: AddonStorageService,
    private _addonInstallService: AddonInstallService,
    private _analyticsService: AnalyticsService,
    private _warcraftService: WarcraftService,
    private _wowUpService: WowUpService,
    private _warcraftInstallationService: WarcraftInstallationService,
    private _addonProviderService: AddonProviderFactory,
    private _addonSyncApiService: AddonSyncApiService,
    private _addonInstallApiService: AddonInstallApiService,
  ) {
    // Main runs the scans and reports each one here, once however many callers share it
    this._addonSyncApiService.onScanEvent(this.onScanEvent);
    // Likewise each sync's failures
    this._addonSyncApiService.onSyncEvent(this.onSyncEvent);

    this.addonInstalled$.subscribe(() => {
      from(this.areAnyAddonsAvailableForUpdate())
        .pipe(first())
        .subscribe((updatesAvailable) => {
          this._anyUpdatesAvailableSrc.next(updatesAvailable);
        });
    });

    this.addonRemoved$
      .pipe(switchMap(() => from(this.areAnyAddonsAvailableForUpdate())))
      .subscribe((updatesAvailable) => {
        this._anyUpdatesAvailableSrc.next(updatesAvailable);
      });

    this.scanUpdate$
      .pipe(switchMap(() => from(this.areAnyAddonsAvailableForUpdate())))
      .subscribe((updatesAvailable) => {
        this._anyUpdatesAvailableSrc.next(updatesAvailable);
      });

    // Attempt to remove addons for clients that were lost
    this._warcraftInstallationService.wowInstallations$
      .pipe(
        filter((installations) => installations.length > 0),
        switchMap((clientTypes) => from(this.reconcileOrphanAddons(clientTypes))),
        catchError((e) => {
          console.error(`reconcileOrphanAddons failed`, e);
          return of(undefined);
        }),
      )
      .subscribe();

    // When legacy installation setup is complete, migrate the addons
    this._warcraftInstallationService.legacyInstallationSrc$
      .pipe(
        first(),
        switchMap((installations) => from(this.handleLegacyInstallations(installations))),
      )
      .subscribe(() => console.log(`Legacy installation addons finished`));

    from(this.areAnyAddonsAvailableForUpdate())
      .pipe(first())
      .subscribe((updatesAvailable) => {
        this._anyUpdatesAvailableSrc.next(updatesAvailable);
      });
  }

  public isInstalling(addonId?: string): boolean {
    return this._addonInstallService.isInstalling(addonId);
  }

  /** Progress of every addon whose dependencies are still being installed */
  public getDependencyInstallStatuses(): DependencyInstallEvent[] {
    return this._addonInstallService.getDependencyInstallStatuses();
  }

  public getInstallStatus(addonId: string): AddonUpdateEvent | undefined {
    return this._addonInstallService.getInstallStatus(addonId);
  }

  public async hasUpdatesAvailable(installation: WowInstallation): Promise<boolean> {
    const addons = await this.getAddons(installation);
    return addons.some((addon) => AddonUtils.needsUpdate(addon));
  }

  private async handleLegacyInstallations(installations: WowInstallation[]): Promise<void> {
    if (installations.length === 0) {
      console.debug(`No legacy installations to migrate`);
      return;
    }

    const allAddons = await this._addonStorage.getAll();

    for (const addon of allAddons) {
      // Legacy addons will not have an installationId
      if (addon.installationId) {
        continue;
      }

      const installation = installations.find((inst) => inst.clientType === addon.clientType);
      if (!installation) {
        continue;
      }

      addon.installationId = installation.id;
      await this.saveAddon(addon);
    }
  }

  public addonMatchesSearchResult(addon1: Addon, addon2: AddonSearchResult): boolean {
    return (
      addon1?.externalId?.toString() === addon2?.externalId?.toString() && addon1.providerName === addon2.providerName
    );
  }

  public async getCategoryPage(category: AddonCategory, installation: WowInstallation): Promise<AddonSearchResult[]> {
    const providers = this._addonProviderService.getEnabledAddonProviders();

    this._analyticsService.trackAction(USER_ACTION_BROWSE_CATEGORY, {
      clientType: getEnumName(WowClientType, installation.clientType),
      category: getEnumName(AddonCategory, category),
    });

    const resultSet: AddonSearchResult[][] = [];
    for (const provider of providers) {
      try {
        const results = await provider.getCategory(category, installation);
        resultSet.push(results);
      } catch (e) {
        console.error(e);
      }
    }

    return _.flatten(resultSet);
  }

  public async getFullDescription(
    installation: WowInstallation,
    providerName: string,
    externalId: string,
    addon?: Addon,
  ): Promise<string> {
    const provider = this._addonProviderService.getProvider(providerName);
    if (!provider) {
      return "";
    }

    return await provider.getDescription(installation, externalId, addon);
  }

  public async getChangelogForSearchResult(
    installation: WowInstallation,
    channelType: AddonChannelType,
    searchResult: AddonSearchResult,
  ): Promise<string> {
    try {
      const provider = this._addonProviderService.getProvider(searchResult.providerName);
      if (!provider) {
        return "";
      }

      const latestFile = SearchResults.getLatestFile(searchResult, channelType);
      if (!latestFile) {
        throw new Error("Latest file not found");
      }

      return await provider.getChangelog(installation, searchResult.externalId, latestFile.externalId ?? "");
    } catch (e) {
      console.error("Failed to get searchResult changelog", e);
      return "";
    }
  }

  public async getChangelogForAddon(installation: WowInstallation, addon: Addon): Promise<string> {
    if (!addon) {
      return "";
    }

    if (addon.latestChangelog && addon.latestChangelogVersion === addon.latestVersion) {
      return addon.latestChangelog;
    }

    try {
      const provider = this._addonProviderService.getProvider(addon.providerName ?? "");
      if (!provider) {
        return "";
      }

      const changelog = await provider.getChangelog(
        installation,
        addon.externalId ?? "",
        addon.externalLatestReleaseId ?? "",
      );

      return changelog;
    } catch (e) {
      console.error("Failed to get addon changelog", e);
      return "";
    }
  }

  public async saveAddon(addon: Addon | undefined): Promise<void> {
    if (!addon) {
      throw new Error("Invalid addon");
    }

    await this._addonStorage.setAsync(addon.id, addon);
  }

  public async search(query: string, installation: WowInstallation): Promise<AddonSearchResult[]> {
    const addonProviders = this._addonProviderService.getEnabledAddonProviders();
    const searchTasks: Promise<AddonSearchResult[]>[] = addonProviders.map(async (p) => {
      try {
        return await p.searchByQuery(query, installation);
      } catch (e) {
        console.error(`Failed during search: ${p.name}`, e);
        this._searchErrorSrc.next(new GenericProviderError(e as Error, p.name));
        return [];
      }
    });

    const searchResults = await Promise.all(searchTasks);

    this._analyticsService.trackAction(USER_ACTION_ADDON_SEARCH, {
      clientType: getEnumName(WowClientType, installation.clientType),
      query,
    });

    const flatResults = searchResults.flat(1);

    return _.orderBy(flatResults, "downloadCount").reverse();
  }

  public async installBaseAddon(
    externalId: string,
    providerName: string,
    installation: WowInstallation,
    onUpdate?: InstallProgressCallback,
    targetFile?: AddonSearchResultFile,
  ): Promise<Addon | undefined> {
    const existingAddon = await this.getByExternalId(externalId, providerName, installation.id);
    if (existingAddon) {
      throw new Error("Addon already installed");
    }

    const addon = await this.getAddon(externalId, providerName, installation, targetFile).toPromise();

    if (addon?.id !== undefined) {
      await this._addonInstallService.install({ addon, installType: "install", saveFirst: true }, onUpdate);
      return addon;
    }

    return undefined;
  }

  public async installPotentialAddon(
    potentialAddon: AddonSearchResult,
    installation: WowInstallation,
    onUpdate?: InstallProgressCallback,
    targetFile?: AddonSearchResultFile,
  ): Promise<void> {
    const existingAddon = await this.getByExternalId(
      potentialAddon.externalId,
      potentialAddon.providerName,
      installation.id,
    );
    if (existingAddon) {
      throw new Error("Addon already installed");
    }

    const latestFile = SearchResults.getLatestFile(potentialAddon, installation.defaultAddonChannelType);
    if (!latestFile) {
      console.warn(`Latest file not found`);
      return undefined;
    }

    await this.installAddon(createAddon(uuidv4(), potentialAddon, targetFile ?? latestFile, installation), onUpdate);
  }

  public getRequiredDependencies(addon: Addon): AddonDependency[] {
    return getRequiredDependencies(addon);
  }

  public getAllAddonsAvailableForUpdate(wowInstallation?: WowInstallation): Promise<Addon[]> {
    return this._addonStorage.getAvailableForUpdate(wowInstallation?.id);
  }

  /** The name of each dependency and whether it is already installed, in the order given */
  public getDependencyDetails(
    dependencies: AddonDependency[],
    providerName: string,
    installation: WowInstallation,
  ): Promise<AddonDependencyDetail[]> {
    return this._addonInstallApiService.getDependencyDetails({
      dependencies,
      providerName,
      installationId: installation.id,
    });
  }

  public async processAutoUpdates(): Promise<AutoUpdateResult> {
    const autoUpdateAddons = await this.getAutoUpdateEnabledAddons();
    const addonsWithUpdates = autoUpdateAddons.filter((addon) => AddonUtils.needsUpdate(addon));

    // An installation can be patched since the last check, so look at what it runs now
    const mismatches = await this.findGameVersionMismatches(addonsWithUpdates, true);
    const skipped = mismatches.map((mismatch) => mismatch.addon);

    const tasks = addonsWithUpdates
      .filter((addon) => !skipped.includes(addon))
      .map((addon) => {
        if (typeof addon.id !== "string") {
          return Promise.resolve(undefined);
        }
        return this.updateAddon(addon)
          .then(() => addon)
          .catch((e) => console.error(e));
      });

    const results = await Promise.all(tasks);
    return { updated: results.filter((res) => res !== undefined).map((res) => res as Addon), skipped };
  }

  /**
   * The addons whose update targets a newer game version than their installation runs. Fails open, an
   * addon is only listed when both versions are known, see AddonUtils.isAddonCompatibleWithInstallation.
   * @param refresh re-read the game versions from Battle.net first, for when the answer gates an install
   */
  public async findGameVersionMismatches(addons: Addon[], refresh = false): Promise<AddonVersionMismatch[]> {
    if (refresh) {
      try {
        await this._warcraftInstallationService.refreshGameVersions();
      } catch (e) {
        console.error("Failed to refresh game versions", e);
      }
    }

    const installations = await this._warcraftInstallationService.getWowInstallationsAsync();

    const mismatches: AddonVersionMismatch[] = [];
    for (const addon of addons) {
      const installation = installations.find((inst) => inst.id === addon.installationId);
      if (installation && !AddonUtils.isAddonCompatibleWithInstallation(addon.gameVersion, installation)) {
        mismatches.push({ addon, installation });
      }
    }

    return mismatches;
  }

  public getAutoUpdateEnabledAddons(): Promise<Addon[]> {
    return this._addonStorage.getAutoUpdateEnabled();
  }

  public getAllByExternalAddonId(externalAddonIds: string[]): Promise<Addon[]> {
    return this._addonStorage.getByExternalIds(externalAddonIds);
  }

  public async hasAnyWithExternalAddonIds(externalAddonIds: string[]): Promise<boolean> {
    const addons = await this.getAllByExternalAddonId(externalAddonIds);
    return addons.length > 0;
  }

  /** Resolves once the addon and any dependencies the new release is missing are installed */
  public updateAddon(addon: Addon, onUpdate?: InstallProgressCallback): Promise<void> {
    return this._addonInstallService.install({ addon, installType: "update" }, onUpdate);
  }

  /** Resolves once the addon and the dependencies it is missing are installed */
  public installAddon(addon: Addon, onUpdate?: InstallProgressCallback): Promise<void> {
    return this._addonInstallService.install({ addon, installType: "install" }, onUpdate);
  }

  public async logDebugData(): Promise<void> {
    if (!this._addonProviderService.hasProvider(ADDON_PROVIDER_CURSEFORGE)) {
      throw new Error("curse provider not found");
    }
    if (!this._addonProviderService.hasProvider(ADDON_PROVIDER_HUB)) {
      throw new Error("hub provider not found");
    }

    const clientMap = {};
    const installations = await this._warcraftInstallationService.getWowInstallationsAsync();
    for (const installation of installations) {
      const clientTypeName = getEnumName(WowClientType, installation.clientType);

      const { addonFolders } = await this._addonSyncApiService.prepareScan({ installationId: installation.id });

      const curseMap = {};
      const hubMap = {};

      addonFolders.forEach((af) => {
        if (af.cfScanResults !== undefined) {
          curseMap[af.cfScanResults.folderName] = af.cfScanResults.fingerprint;
        }

        if (af.wowUpScanResults !== undefined) {
          hubMap[af.wowUpScanResults.folderName] = af.wowUpScanResults.fingerprint;
        }
      });

      clientMap[clientTypeName] = {
        curse: curseMap,
        hub: hubMap,
      };

      console.log(`clientType ${clientTypeName} addon fingerprints`);
    }

    console.log(JSON.stringify(clientMap));
  }

  public getAddonById(addonId: string): Promise<Addon> {
    return this._addonStorage.get(addonId);
  }

  public async getAddonByUrl(url: URL, installation: WowInstallation): Promise<SearchByUrlResult | undefined> {
    const provider = await this._addonProviderService.getAddonProviderForUri(url);
    if (!provider) {
      console.warn(`No provider found for url: ${url.toString()}`);
      return undefined;
    }

    return await provider.searchByUrl(url, installation);
  }

  public getAddon(
    externalId: string,
    providerName: string,
    installation: WowInstallation,
    targetFile?: AddonSearchResultFile,
  ): Observable<Addon | undefined> {
    const targetAddonChannel = installation.defaultAddonChannelType;
    const provider = this._addonProviderService.getProvider(providerName);
    if (!provider) {
      throw new Error(`Provider not found: ${providerName}`);
    }

    return from(provider.getById(externalId, installation)).pipe(
      map((searchResult) => {
        if (!searchResult) {
          console.warn("provider get by id returned nothing");
          return undefined;
        }

        const latestFile = SearchResults.getLatestFile(searchResult, targetAddonChannel);
        if (!latestFile) {
          console.warn(`Latest file not found`);
          return undefined;
        }

        return createAddon(uuidv4(), searchResult, targetFile ?? latestFile, installation);
      }),
    );
  }

  public async showInstalledFolder(addon: Addon, folderName: string): Promise<void> {
    await this._warcraftService.showAddonFolder(addon.installationId ?? "", folderName);
  }

  public async removeAddon(
    addon: Addon | undefined,
    removeDependencies = false,
    removeDirectories = true,
  ): Promise<void> {
    if (addon === undefined) {
      throw new Error("Invalid addon");
    }

    const { removedAddons } = await this._addonInstallApiService.removeAddon({
      addon,
      removeDependencies,
      removeDirectories,
    });

    for (const removed of removedAddons) {
      this._addonRemovedSrc.next(removed.id);
      this.trackInstallAction("remove", removed);
    }
  }

  public async getAllAddons(installation: WowInstallation): Promise<Addon[]> {
    return await this._addonStorage.getAllForInstallationIdAsync(installation.id);
  }

  /**
   * Scan the installation's addon folders and replace its saved addons with the result.
   * Only one scan runs per installation at a time: a call made while one is running waits for it
   * and then scans again, so overlapping scans can't each save a copy of every addon (#1561).
   */
  public async rescanInstallation(installation: WowInstallation, joinRunning = false): Promise<Addon[]> {
    if (!installation) {
      return [];
    }

    console.debug(`[addon-service] rescanInstallation: ${installation.displayName}`);
    // Main queues it behind a scan already running, keeps the saved addons' settings and replaces them
    const addons = await this.scanAddons(installation, true, joinRunning);

    this._addonActionSrc.next({ type: "scan" });

    return addons;
  }

  public async getProviderAddons(providerName: string): Promise<Addon[]> {
    if (!providerName) {
      return [];
    }

    return await this._addonStorage.getAllForProviderAsync(providerName);
  }

  public async getAddons(installation: WowInstallation, rescan = false): Promise<Addon[]> {
    if (!installation) {
      return [];
    }

    if (rescan) {
      return await this.rescanInstallation(installation);
    }

    const addons = await this._addonStorage.getAllForInstallationIdAsync(installation.id);
    if (addons.length > 0) {
      return addons;
    }

    // Nothing saved yet: share a scan that's already running rather than starting another
    return await this.rescanInstallation(installation, true);
  }

  public async getAddonForProtocol(protocol: string): Promise<ProtocolSearchResult | undefined> {
    const addonProvider = await this._addonProviderService.getAddonProviderForProtocol(protocol);
    if (!addonProvider) {
      throw new Error(`No addon provider found for protocol ${protocol}`);
    }

    this._analyticsService.trackAction(USER_ACTION_ADDON_PROTOCOL_SEARCH, {
      protocol,
    });

    return await addonProvider.searchProtocol(protocol);
  }

  /**
   * Check every installed WoW client's addons for updates. Main runs the sync, sharing one already
   * running, and reports each failure on its sync event (`onSyncEvent`).
   */
  public async syncAllClients(): Promise<void> {
    console.debug("syncAllClients");
    this._syncingSrc.next(true);

    try {
      await this._addonSyncApiService.syncAll();
    } catch (e) {
      console.error(e);
    } finally {
      this._syncingSrc.next(false);
      this._addonActionSrc.next({ type: "sync" });
    }

    this._anyUpdatesAvailableSrc.next(await this.areAnyAddonsAvailableForUpdate());
  }

  private onSyncEvent = (event: AddonSyncEvent): void => {
    if (event.type !== "syncError") {
      return;
    }

    const installation = event.installationId
      ? this._warcraftInstallationService.getWowInstallation(event.installationId)
      : undefined;

    this._syncErrorSrc.next(
      new AddonSyncError({
        providerName: event.providerName,
        installationName: installation?.displayName ?? "",
        addonName: event.addonName,
        innerError: event.error ? reviveProviderError(event.error) : undefined,
      }),
    );
  };

  private async migrateLocalAddons(installation: WowInstallation): Promise<void> {
    const existingAddons = await this.getAllAddons(installation);
    if (!existingAddons.length) {
      console.log(`[MigrateInstall] ${installation.displayName} no addons found`);
      return;
    }

    const needsMigration = await this.anyNeedsMigration(existingAddons);
    if (!needsMigration) {
      console.log(`[MigrateInstall] ${installation.displayName} No addons needed to be migrated`);
      return;
    }

    let migratedCt = 0;
    for (const addon of existingAddons) {
      const didMigrate = await this.migrateLocalAddon(addon);
      if (didMigrate) {
        migratedCt += 1;
      }
    }

    console.log(`[MigrateInstall] Local addons complete: [${migratedCt}] ${installation.displayName}`);
  }

  public async migrateDeep(installation: WowInstallation): Promise<void> {
    await this.migrateLocalAddons(installation);

    console.log(`[MigrateInstall] ${installation.displayName}`);
    const existingAddons = await this.getAllAddons(installation);
    if (!existingAddons.length) {
      console.log(`[MigrateInstall] ${installation.displayName} no addons found`);
      return;
    }

    const needsMigration = await this.anyNeedsMigration(existingAddons);
    if (!needsMigration) {
      console.log(`[MigrateInstall] ${installation.displayName} No addons needed to be migrated`);
      return;
    }

    const scannedAddons = await this.scanAddons(installation);
    for (const addon of existingAddons) {
      await this.migrateSyncAddon(addon, scannedAddons);
    }
  }

  private async anyNeedsMigration(addons: Addon[]): Promise<boolean> {
    for (const addon of addons) {
      if (await this.needsMigration(addon)) {
        return true;
      }
    }
    return false;
  }

  private async needsMigration(addon: Addon): Promise<boolean> {
    const migrationNeeded =
      typeof addon.gameVersion === "string" ||
      addon.providerName === ADDON_PROVIDER_HUB_LEGACY ||
      typeof addon.autoUpdateNotificationsEnabled === "undefined" ||
      !addon.installedFolderList ||
      !addon.externalChannel;

    // Checked last: the provider may be in main, so this one costs an ipc call
    return migrationNeeded || (await this._addonProviderService.shouldMigrate(addon));
  }

  private async migrateLocalAddon(addon: Addon): Promise<boolean> {
    let changed = false;
    if (typeof addon.gameVersion === "string") {
      console.log(`[MigrateAddon] '${addon.name}' Updating gameVersion array`);
      addon.gameVersion = [addon.gameVersion];
      changed = true;
    }

    if (typeof addon.autoUpdateNotificationsEnabled === "undefined") {
      console.log(`[MigrateAddon] '${addon.name}' Updating autoUpdateNotificationsEnabled`);
      addon.autoUpdateNotificationsEnabled = addon.autoUpdateEnabled;
      changed = true;
    }

    if (addon.providerName === ADDON_PROVIDER_HUB_LEGACY) {
      console.log(`[MigrateAddon] '${addon.name}' Updating legacy hub name`);
      addon.providerName = ADDON_PROVIDER_HUB;
      changed = true;
    }

    if (changed) {
      await this.saveAddon(addon);
    }

    return changed;
  }

  private async migrateSyncAddon(addon: Addon, scannedAddons: Addon[]): Promise<void> {
    const scannedAddon = scannedAddons.find(
      (sa) => sa.externalId === addon.externalId && addon.providerName === sa.providerName,
    );

    if (!scannedAddon) {
      console.log(`[MigrateAddon] '${addon.name}' No scanned addon found`);
      return;
    }

    addon.installedExternalReleaseId = scannedAddon.externalLatestReleaseId;
    addon.externalChannel = scannedAddon.externalChannel;

    // Fill in any addons where this is missing
    if (!addon.installedFolderList) {
      addon.installedFolderList = scannedAddon.installedFolderList;
    }

    await this.saveAddon(addon);
  }

  public async setInstallationAutoUpdate(installation: WowInstallation): Promise<void> {
    const addons = await this._addonStorage.getAllForInstallationIdAsync(installation.id);
    if (addons.length === 0) {
      console.log(`No addons were found to set auto update: ${installation.location}`);
      return;
    }

    console.log(`Setting ${addons.length} addons to auto update: ${installation.defaultAutoUpdate.toString()}`);

    for (const addon of addons) {
      addon.autoUpdateEnabled = installation.defaultAutoUpdate;
    }

    await this._addonStorage.saveAll(addons);
    console.log(`Auto update set complete`);
  }

  /**
   * Read the installation's addons off disk; main lists, fingerprints and matches them
   * @param save replace the installation's saved addons with the result, keeping the saved addons of
   * providers a scan can't find again (e.g. GitHub). Without it the scan only reads.
   * @param joinRunning with save, share a saving scan already running rather than queue one after it
   */
  private async scanAddons(installation: WowInstallation, save = false, joinRunning = false): Promise<Addon[]> {
    if (!installation) {
      return [];
    }

    const addons = await this._addonSyncApiService.scan({ installationId: installation.id, save, joinRunning });
    // Not the array itself: devtools keeps a live reference to whatever is logged so it can be
    // expanded, which pinned every addon of every scan in the inspector's heap for the life of
    // the session.
    console.debug(`scan complete: ${addons.length} addons`);
    return addons;
  }

  private onScanEvent = (event: AddonScanEvent): void => {
    switch (event.type) {
      case "start":
        this._scanUpdateSrc.next({ type: ScanUpdateType.Start });
        break;
      case "folders":
        this._scanUpdateSrc.next({ type: ScanUpdateType.Update, currentCount: 0, totalCount: event.totalCount });
        break;
      case "providerError":
        this._scanErrorSrc.next(
          new AddonScanError({ providerName: event.providerName, innerError: reviveProviderError(event.error) }),
        );
        break;
      case "complete":
        this._scanUpdateSrc.next({ type: ScanUpdateType.Complete });
        break;
    }
  };

  public async setProvider(
    addon: Addon | undefined,
    externalId: string,
    providerName: string,
    installation: WowInstallation,
  ): Promise<void> {
    if (addon === undefined) {
      throw new Error("Invalid addon");
    }

    const provider = this._addonProviderService.getProvider(providerName);
    if (!provider) {
      throw new Error(`Provider not found: ${providerName}`);
    }

    const isInstalled = await this.isInstalled(externalId, providerName, installation);
    if (isInstalled) {
      throw new Error(ERROR_ADDON_ALREADY_INSTALLED);
    }

    const externalAddon = await firstValueFrom(this.getAddon(externalId, providerName, installation));
    if (!externalAddon) {
      throw new Error(`External addon not found: ${providerName}|${externalId}`);
    }

    await this._addonInstallService.install({
      addon: externalAddon,
      originalAddon: addon,
      installType: "install",
      saveFirst: true,
    });
    await this.removeAddon(addon, false, false);
  }

  public async reconcileOrphanAddons(installations: WowInstallation[]): Promise<void> {
    const addons = await this._addonStorage.getAll();

    for (const addon of addons) {
      if (!addon.installationId) {
        console.debug(
          `Removing detached legacy addon [${getEnumName(WowClientType, addon.clientType)}]: ${addon.name}`,
        );
        await this.removeAddon(addon, false, false);
        continue;
      }

      const installation = installations.find((installation) => installation.id === addon.installationId);
      if (installation) {
        continue;
      }

      console.debug(`Removing orphaned addon [${getEnumName(WowClientType, addon.clientType)}]: ${addon.name}`);
      await this.removeAddon(addon, false, false);
    }
  }

  public getFeaturedAddons(installation: WowInstallation): Observable<AddonSearchResult[]> {
    return forkJoin(
      this._addonProviderService.getEnabledAddonProviders().map(async (p) => {
        try {
          return await p.getFeaturedAddons(installation);
        } catch (e) {
          console.error(`Failed to get featured addons: ${p.name}`, e);
          this._searchErrorSrc.next(new GenericProviderError(e as Error, p.name));
          return [];
        }
      }),
    ).pipe(
      map((results) => {
        return _.orderBy(results.flat(1), ["downloadCount"]).reverse();
      }),
    );
  }

  public async getByExternalId(
    externalId: string,
    providerName: string,
    installationId: string,
  ): Promise<Addon | undefined> {
    return await this._addonStorage.getByExternalIdAsync(externalId, providerName, installationId);
  }

  public async isInstalled(externalId: string, providerName: string, installation: WowInstallation): Promise<boolean> {
    const addon = await this.getByExternalId(externalId, providerName, installation.id);
    return !!addon;
  }

  // TODO move this to a different service
  public setProviderEnabled(providerName: string, enabled: boolean): void {
    const provider = this._addonProviderService.getProvider(providerName);
    if (provider) {
      provider.enabled = enabled;
    }

    this._addonProviderChangeSrc.next(provider);
  }

  public async backfillAddons(): Promise<void> {
    const installations = await this._warcraftInstallationService.getWowInstallationsAsync();

    for (const installation of installations) {
      const addons = await this._addonStorage.getAllForInstallationIdAsync(installation.id);
      for (const addon of addons) {
        await this.backfillAddon(addon);
        await this.backfillAddonInstalledFolderList(addon);
      }
    }
  }

  private async backfillAddonInstalledFolderList(addon: Addon): Promise<void> {
    if (addon.installedFolderList) {
      return;
    }

    addon.installedFolderList = addon.installedFolders?.split(",") ?? [];
    await this.saveAddon(addon);
  }

  public async backfillAddon(addon: Addon): Promise<void> {
    if (addon.externalIds && containsOwnExternalId(addon)) {
      return;
    }

    try {
      const tocFiles = await this._warcraftService.getAddonTocs(
        addon.installationId ?? "",
        addon.installedFolderList ?? [],
      );
      const orderedTocFiles = _.orderBy(tocFiles, ["wowInterfaceId", "loadOnDemand"], ["desc", "asc"]);
      const primaryToc = _.first(orderedTocFiles);
      if (!primaryToc) {
        throw new Error("Could not find primary toc");
      }

      setExternalIds(addon, primaryToc, new Set(this._addonProviderService.getProviderNames()));
      await this.saveAddon(addon);
    } catch (e) {
      console.error(e);
    }
  }

  private trackInstallAction(installType: InstallType, addon: Addon) {
    this._analyticsService.trackAction(USER_ACTION_ADDON_INSTALL, {
      clientType: getEnumName(WowClientType, addon.clientType),
      provider: addon.providerName,
      addon: addon.name,
      addonId: addon.externalId,
      installType,
    });
  }

  private async areAnyAddonsAvailableForUpdate(): Promise<boolean> {
    const addons = await this.getAllAddonsAvailableForUpdate();
    return addons.length > 0;
  }
}
