import * as _ from "lodash";

import { BehaviorSubject, forkJoin, from, Observable, Subject } from "rxjs";
import { distinctUntilChanged, map } from "rxjs/operators";
import { v4 as uuidv4 } from "uuid";

import { Injectable } from "@angular/core";

import {
  ADDON_PROVIDER_CURSEFORGE,
  ADDON_PROVIDER_HUB,
  USER_ACTION_ADDON_INSTALL,
  USER_ACTION_ADDON_PROTOCOL_SEARCH,
  USER_ACTION_ADDON_SEARCH,
  USER_ACTION_BROWSE_CATEGORY,
} from "../../../common/constants";

import { AddonScanError, AddonSyncError, GenericProviderError } from "../../errors";

import { AddonUpdateEvent } from "../../models/wowup/addon-update-event";

import { getEnumName, WowInstallation } from "wowup-lib-core";
import * as SearchResults from "../../utils/search-result.utils";

import { AnalyticsService } from "../analytics/analytics.service";

import { WarcraftInstallationService } from "../warcraft/warcraft-installation.service";
import { WarcraftService } from "../warcraft/warcraft.service";
import { AddonProviderFactory } from "./addon.provider.factory";
import { AddonApiService } from "../api/addon-api.service";
import { AddonSyncApiService } from "../api/addon-sync-api.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";
import { AddonUpdateApiService } from "../api/addon-update-api.service";
import { createAddon, getRequiredDependencies } from "../../../common/addons/create-addon";
import { AddonDependencyDetail } from "../../../common/models/addon-install";
import { AddonScanEvent, AddonSyncEvent } from "../../../common/models/addon-scan";
import { AddonSettings } from "../../../common/models/addon-settings";
import { AddonUpdateCounts, AddonVersionMismatch, AutoUpdateResult } from "../../../common/models/addon-update";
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

@Injectable({
  providedIn: "root",
})
export class AddonService {
  private readonly _addonRemovedSrc = new Subject<string>();
  private readonly _scanUpdateSrc = new BehaviorSubject<ScanUpdate>({ type: ScanUpdateType.Unknown });

  private readonly _syncErrorSrc = new Subject<AddonSyncError>();
  private readonly _scanErrorSrc = new Subject<AddonScanError>();
  private readonly _searchErrorSrc = new Subject<GenericProviderError>();

  private readonly _updateCountsSrc = new BehaviorSubject<AddonUpdateCounts>({ total: 0, byInstallation: {} });
  private readonly _addonProviderChangeSrc = new Subject<AddonProvider>();
  private readonly _syncingSrc = new BehaviorSubject<boolean>(false);
  private _hasSyncEvent = false;

  public readonly addonInstalled$ = this._addonInstallService.addonInstalled$;
  public readonly addonRemoved$ = this._addonRemovedSrc.asObservable();
  public readonly scanUpdate$ = this._scanUpdateSrc.asObservable();
  public readonly installError$ = this._addonInstallService.installError$;
  public readonly syncError$ = this._syncErrorSrc.asObservable();
  public readonly scanError$ = this._scanErrorSrc.asObservable();
  public readonly searchError$ = this._searchErrorSrc.asObservable();
  /** How many addons have an update. Main sends these whenever they change, zero until the first arrive. */
  public readonly updateCounts$ = this._updateCountsSrc.asObservable();
  public readonly anyUpdatesAvailable$ = this.updateCounts$.pipe(
    map((counts) => counts.total > 0),
    distinctUntilChanged(),
  );
  public readonly addonProviderChange$ = this._addonProviderChangeSrc.asObservable();
  public readonly syncing$ = this._syncingSrc.asObservable();
  public readonly dependencyInstall$ = this._addonInstallService.dependencyInstall$;
  /** True while any install, or the dependencies one pulled in, is still running */
  public readonly installing$ = this._addonInstallService.installing$;

  public constructor(
    private _addonApiService: AddonApiService,
    private _addonInstallService: AddonInstallService,
    private _analyticsService: AnalyticsService,
    private _warcraftService: WarcraftService,
    private _warcraftInstallationService: WarcraftInstallationService,
    private _addonProviderService: AddonProviderFactory,
    private _addonSyncApiService: AddonSyncApiService,
    private _addonInstallApiService: AddonInstallApiService,
    private _addonUpdateApiService: AddonUpdateApiService,
  ) {
    // Main runs the scans and reports each one here, once however many callers share it
    this._addonSyncApiService.onScanEvent(this.onScanEvent);
    // Likewise each sync's failures
    this._addonSyncApiService.onSyncEvent(this.onSyncEvent);

    // Addons main dropped without being asked for each one: replaced by another provider's, or their client is gone
    this._addonInstallApiService.onAddonsRemoved(this.onAddonsRemoved);

    this._addonUpdateApiService.onUpdateCounts((counts) => this._updateCountsSrc.next(counts));
    this.loadUpdateCounts().catch((e) => console.error("Failed to get the update counts", e));
    this.loadSyncStatus().catch((e) => console.error("Failed to get the sync status", e));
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

  /**
   * Change only these settings of the saved addons.
   * @returns the addons as saved, without any that are no longer saved
   */
  public updateAddonSettings(addonIds: string[], settings: Partial<AddonSettings>): Promise<Addon[]> {
    return this._addonApiService.updateSettings(addonIds, settings);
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

  /**
   * Main syncs every client and updates the addons set to update on their own, sharing a run already
   * going. Each install shows up like any other, this resolves once the last one is done.
   */
  public async processAutoUpdates(): Promise<AutoUpdateResult> {
    const result = await this._addonUpdateApiService.runAutoUpdates();
    await this.reloadGameVersions();
    return result;
  }

  /**
   * The addons whose update targets a newer game version than their installation runs right now, each
   * with its installation. Fails open, see isAddonCompatibleWithInstallation.
   */
  public async findGameVersionMismatches(addons: Addon[]): Promise<AddonVersionMismatch[]> {
    const mismatches = await this._addonUpdateApiService.findGameVersionMismatches(addons);
    await this.reloadGameVersions();

    return mismatches.flatMap((mismatch) => {
      // Main answers with copies, callers compare with the addons they passed in
      const addon = addons.find((a) => a.id === mismatch.addon.id);
      if (!addon) {
        return [];
      }
      // Main has no translated name for it
      const displayName = this._warcraftInstallationService.getWowInstallation(mismatch.installation.id)?.displayName;
      return [
        {
          addon,
          installation: { ...mismatch.installation, displayName: displayName ?? mismatch.installation.displayName },
        },
      ];
    });
  }

  private async reloadGameVersions(): Promise<void> {
    try {
      await this._warcraftInstallationService.reloadGameVersions();
    } catch (e) {
      console.error("Failed to reload game versions", e);
    }
  }

  /** What main sends from now on is newer than the answer, so that is only used when nothing was sent yet */
  private async loadUpdateCounts(): Promise<void> {
    const initial = this._updateCountsSrc.value;
    const counts = await this._addonUpdateApiService.getUpdateCounts();
    if (this._updateCountsSrc.value === initial) {
      this._updateCountsSrc.next(counts);
    }
  }

  /** A sync can have been started before the page was reloaded */
  private async loadSyncStatus(): Promise<void> {
    const isSyncing = await this._addonSyncApiService.isSyncing();
    if (isSyncing && !this._hasSyncEvent) {
      this._syncingSrc.next(true);
    }
  }

  public getAllByExternalAddonId(externalAddonIds: string[]): Promise<Addon[]> {
    return this._addonApiService.getByExternalIds(externalAddonIds);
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

  public getAddonById(addonId: string): Promise<Addon | undefined> {
    return this._addonApiService.getById(addonId);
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

    this.onAddonsRemoved(removedAddons);
  }

  private onAddonsRemoved = (addons: Addon[]): void => {
    for (const addon of addons) {
      this._addonRemovedSrc.next(addon.id);
      this.trackInstallAction("remove", addon);
    }
  };

  public async getAllAddons(installation: WowInstallation): Promise<Addon[]> {
    return await this._addonApiService.getAllForInstallation(installation.id);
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
    return await this.scanAddons(installation, true, joinRunning);
  }

  public async getAddons(installation: WowInstallation, rescan = false): Promise<Addon[]> {
    if (!installation) {
      return [];
    }

    if (rescan) {
      return await this.rescanInstallation(installation);
    }

    const addons = await this._addonApiService.getAllForInstallation(installation.id);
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
   * running, and reports its start, each failure and its end on its sync event (`onSyncEvent`).
   */
  public async syncAllClients(): Promise<void> {
    console.debug("syncAllClients");
    try {
      await this._addonSyncApiService.syncAll();
    } catch (e) {
      console.error(e);
    }
  }

  private onSyncEvent = (event: AddonSyncEvent): void => {
    if (event.type !== "syncError") {
      this._hasSyncEvent = true;
      this._syncingSrc.next(event.type === "start");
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

  /**
   * Replace the addon with the same one from another provider. Main keeps the old one when that fails,
   * and reports it removed (`onAddonsRemoved`) when it doesn't.
   */
  public async setProvider(addon: Addon | undefined, externalId: string, providerName: string): Promise<void> {
    if (addon?.id === undefined) {
      throw new Error("Invalid addon");
    }

    await this._addonInstallApiService.setProvider({ addonId: addon.id, externalId, providerName });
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
    return await this._addonApiService.getByExternalId(externalId, providerName, installationId);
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

  private trackInstallAction(installType: InstallType, addon: Addon) {
    this._analyticsService.trackAction(USER_ACTION_ADDON_INSTALL, {
      clientType: getEnumName(WowClientType, addon.clientType),
      provider: addon.providerName,
      addon: addon.name,
      addonId: addon.externalId,
      installType,
    });
  }
}
