import {
  Addon,
  AddonFolder,
  AddonProvider,
  AddonSearchResult,
  GenericProviderError,
  WowInstallation,
} from "wowup-lib-core";

import {
  AddonScanEvent,
  AddonScanRequest,
  AddonScanSource,
  AddonSyncEvent,
  AddonSyncFailure,
  AppliedAddonSync,
  ApplyAddonSyncRequest,
  FolderScanResults,
  PrepareAddonScanRequest,
  PreparedAddonScan,
  ScanAddonsRequest,
} from "../../../src/common/models/addon-scan";
import { ProviderLookup } from "../addon-providers/addon-provider-registry";
import { serializeProviderError } from "../addon-providers/provider-errors";
import { AddonRepository } from "./addon-repository";
import { assembleScannedAddons, mergeAddonSettings, removeNonRescanFolders, ScanAssemblyLog } from "./scan-assembly";
import { applyAddonSync } from "./sync-results";

export interface AddonSyncDeps {
  repository: AddonRepository;
  getInstallations: () => WowInstallation[];
  getAddonFolderPath: (installation: WowInstallation) => string;
  listAddons: (addonFolderPath: string, scanSymlinks: boolean) => Promise<AddonFolder[]>;
  /** The user's "scan symlinked folders" preference */
  getScanSymlinks: () => boolean;
  /** Which fingerprints this build's providers match on */
  fingerprintSources: AddonScanSource[];
  /** Names of the directories directly inside a folder */
  listDirectories: (dirPath: string) => Promise<string[]>;
  getFingerprints: (request: AddonScanRequest) => Promise<FolderScanResults[]>;
  getLatestDirUpdateTime: (dirPath: string) => Promise<number>;
  newId: () => string;
  /** Undefined until the renderer has sent the providers' config */
  getProviders: () => ProviderLookup | undefined;
  /** Each scan's progress and provider failures, see `AddonScanEvent` */
  onScanEvent: (event: AddonScanEvent) => void;
  /** Each sync's start, failures and end, see `AddonSyncEvent` */
  onSyncEvent: (event: AddonSyncEvent) => void;
  log: ScanAssemblyLog & { error(...args: unknown[]): void };
}

/**
 * Scanning and syncing an installation's addons. A scan lists and fingerprints the folders, lets each
 * enabled provider match the ones no provider before it claimed, and builds the addon list from that.
 * A sync asks each enabled provider for the latest version of its addons and applies the answers.
 */
export class AddonSyncService {
  /** Saving scan running right now, by installation id */
  private readonly _activeScans = new Map<string, Promise<Addon[]>>();
  /** Saving scan waiting for the running one to finish, by installation id */
  private readonly _queuedScans = new Map<string, Promise<Addon[]>>();
  /** The sync of every installation running right now; callers meanwhile share it */
  private _activeSync: Promise<void> | undefined;

  public constructor(private readonly deps: AddonSyncDeps) {}

  /**
   * Check every installation's addons for updates: one request per batch provider across all
   * installations, then each other provider per installation. A provider that fails is reported
   * (`syncError`) and the rest still run. A call while a sync runs shares that sync.
   */
  public syncAll(): Promise<void> {
    if (this._activeSync === undefined) {
      this._activeSync = this.runSync().finally(() => {
        this._activeSync = undefined;
      });
    }
    return this._activeSync;
  }

  /** Whether a sync of every installation is running, for a page that missed its start event */
  public get isSyncing(): boolean {
    return this._activeSync !== undefined;
  }

  private async runSync(): Promise<void> {
    const providers = this.deps.getProviders();
    if (!providers) {
      throw new Error("Addon providers are not initialized");
    }

    const installations = this.deps.getInstallations();
    const enabled = providers.getEnabledProviders();

    this.deps.onSyncEvent({ type: "start" });
    try {
      for (const provider of enabled.filter((p) => p.canBatchFetch)) {
        await this.syncBatchProvider(provider, installations);
      }

      for (const provider of enabled.filter((p) => !p.canBatchFetch)) {
        for (const installation of installations) {
          await this.syncStandardProvider(provider, installation);
        }
      }
    } finally {
      this.deps.onSyncEvent({ type: "complete" });
    }
  }

  /** One request for all of the provider's addons, then each installation's answer applied on its own */
  private async syncBatchProvider(provider: AddonProvider, installations: WowInstallation[]): Promise<void> {
    try {
      const addons = this.deps.repository.getAllForProvider(provider.name).filter((a) => a.isIgnored === false);
      if (addons.length === 0) {
        return;
      }

      const addonIds = addons.map((a) => a.externalId).filter((id): id is string => !!id);
      const batch = await provider.getAllBatch(installations, addonIds);
      const addonsFor = (installationId: string) => addons.filter((a) => a.installationId === installationId);

      for (const [installationId, errors] of Object.entries(batch.errors)) {
        const installationAddons = addonsFor(installationId);
        const ownErrors = this.errorsForAddons(errors, installationAddons);
        if (ownErrors.length > 0) {
          this.applyProviderAnswer(provider, installationId, installationAddons, [], ownErrors);
        }
      }

      for (const [installationId, searchResults] of Object.entries(batch.installationResults)) {
        if (searchResults.length > 0) {
          this.applyProviderAnswer(provider, installationId, addonsFor(installationId), searchResults, []);
        }
      }
    } catch (e) {
      // As the renderer's sync did: a failed batch request is logged, not shown
      this.deps.log.error(`sync failed: ${provider.name}`, e);
    }
  }

  /**
   * A batch request carries every installation's addon ids, and a provider can report an id as
   * missing for each installation it has no result for, including installations that don't have
   * that addon (the hub does). Keep only the errors about these addons, plus any that name no addon.
   */
  private errorsForAddons(errors: Error[], addons: Addon[]): Error[] {
    const externalIds = new Set(addons.map((a) => a.externalId?.toString()));
    return errors.filter((error) => {
      const addonId = (error as { addonId?: string }).addonId;
      return !addonId || externalIds.has(addonId.toString());
    });
  }

  private async syncStandardProvider(provider: AddonProvider, installation: WowInstallation): Promise<void> {
    // Every addon of the installation goes to applySync, as the renderer's sync sent them, so a result
    // naming another provider still lands on that provider's addon
    const addons = this.deps.repository.getAllForInstallation(installation.id).filter((a) => a.isIgnored === false);
    const addonIds = addons
      .filter((a) => a.providerName === provider.name)
      .map((a) => a.externalId)
      .filter((id): id is string => typeof id === "string");
    if (addonIds.length === 0) {
      return;
    }

    try {
      const { searchResults, errors } = await provider.getAll(installation, addonIds);
      this.applyProviderAnswer(provider, installation.id, addons, searchResults, errors);
    } catch (e) {
      this.deps.log.error(`sync failed: ${provider.name}`, e);
      this.deps.onSyncEvent({
        type: "syncError",
        providerName: provider.name,
        installationId: installation.id,
        error: serializeProviderError(e),
      });
    }
  }

  /** Save one provider's answer and report the addons it failed for or returned no file for */
  private applyProviderAnswer(
    provider: AddonProvider,
    installationId: string,
    addons: Addon[],
    searchResults: AddonSearchResult[],
    errors: Error[],
  ): void {
    const failures: AddonSyncFailure[] = errors.map((error) => ({
      addonId: (error as { addonId?: string }).addonId,
      warningType: error instanceof GenericProviderError ? error.warningType : undefined,
    }));

    const applied = this.applySync({ providerName: provider.name, addons, searchResults, failures });

    errors.forEach((error, idx) => {
      this.deps.onSyncEvent({
        type: "syncError",
        providerName: provider.name,
        installationId,
        addonName: applied.failureAddonNames[idx],
        error: serializeProviderError(error),
      });
    });

    for (const noFileAddon of applied.noFileAddons) {
      this.deps.onSyncEvent({
        type: "syncError",
        providerName: noFileAddon.providerName,
        installationId,
        addonName: noFileAddon.name,
      });
    }
  }

  public scan(request: ScanAddonsRequest): Promise<Addon[]> {
    if (!request.save) {
      return this.runScan(request.installationId, false);
    }

    const { installationId } = request;
    const active = this._activeScans.get(installationId);
    if (active !== undefined && request.joinRunning) {
      return active;
    }

    const queued = this._queuedScans.get(installationId);
    if (queued !== undefined) {
      return queued;
    }

    if (active === undefined) {
      return this.startSavingScan(installationId);
    }

    const next = active
      .catch(() => undefined)
      .then(() => {
        this._queuedScans.delete(installationId);
        return this.startSavingScan(installationId);
      });
    this._queuedScans.set(installationId, next);
    return next;
  }

  private startSavingScan(installationId: string): Promise<Addon[]> {
    const scan = this.runScan(installationId, true).finally(() => this._activeScans.delete(installationId));
    this._activeScans.set(installationId, scan);
    return scan;
  }

  private async runScan(installationId: string, save: boolean): Promise<Addon[]> {
    const providers = this.deps.getProviders();
    if (!providers) {
      throw new Error("Addon providers are not initialized");
    }

    const installation = this.getInstallation(installationId);
    this.deps.onScanEvent({ installationId, type: "start" });
    try {
      const nonRescanProviders = save ? providers.getNonRescanProviderNames() : undefined;
      const { addonFolders } = await this.prepareScan({ installationId, nonRescanProviders });

      if (addonFolders.length > 0) {
        this.deps.onScanEvent({ installationId, type: "folders", totalCount: addonFolders.length });
        await this.matchAddonFolders(installation, addonFolders, providers);
      }

      return await this.completeScan(installation, addonFolders, providers, nonRescanProviders, save);
    } finally {
      this.deps.onScanEvent({ installationId, type: "complete" });
    }
  }

  /** Let each enabled provider set matchingAddon on the folders no provider before it claimed */
  private async matchAddonFolders(
    installation: WowInstallation,
    addonFolders: AddonFolder[],
    providers: ProviderLookup,
  ): Promise<void> {
    for (const provider of providers.getEnabledProviders()) {
      try {
        const validFolders = addonFolders.filter((af) => !af.ignoreReason && !af.matchingAddon && af.tocs.length > 0);
        await provider.scan(installation, installation.defaultAddonChannelType, validFolders);
      } catch (e) {
        this.deps.log.error(`scan failed: ${provider.name}`, e);
        this.deps.onScanEvent({
          installationId: installation.id,
          type: "providerError",
          providerName: provider.name,
          error: serializeProviderError(e),
        });
      }
    }
  }

  /** List the installation's addon folders, flag the ones to skip, and fingerprint them */
  public async prepareScan(request: PrepareAddonScanRequest): Promise<PreparedAddonScan> {
    const installation = this.getInstallation(request.installationId);
    const addonFolderPath = this.deps.getAddonFolderPath(installation);
    const addonFolders = await this.deps.listAddons(addonFolderPath, this.deps.getScanSymlinks());
    if (addonFolders.length === 0) {
      return { addonFolders: [] };
    }

    await this.markGitFolders(addonFolders);

    if (Array.isArray(request.nonRescanProviders)) {
      removeNonRescanFolders(
        addonFolders,
        this.deps.repository.getAllForInstallation(installation.id),
        new Set(request.nonRescanProviders),
        this.deps.log,
      );
    }

    await this.setFingerprints(addonFolders);

    return { addonFolders };
  }

  /** Build the installation's addon list from the matched folders, and save it when asked */
  private async completeScan(
    installation: WowInstallation,
    addonFolders: AddonFolder[],
    providers: ProviderLookup,
    nonRescanProviders: string[] | undefined,
    save: boolean,
  ): Promise<Addon[]> {
    const existing = this.deps.repository.getAllForInstallation(installation.id);

    // Read from the store now rather than before matching, so anything saved during the providers' matching counts
    const nonRescan = new Set(nonRescanProviders ?? []);
    const keptAddons = existing.filter((addon) => nonRescan.has(addon.providerName ?? ""));

    const scanned = await assembleScannedAddons(
      addonFolders,
      keptAddons,
      installation,
      new Set(providers.getProviderNames()),
      this.deps,
    );

    if (!save) {
      return scanned;
    }

    const addons = mergeAddonSettings(existing, scanned);
    this.deps.log.debug(`addons: ${addons.length} for ${installation.displayName}`);
    this.deps.repository.replaceAllForInstallation(installation.id, addons);

    return addons;
  }

  /**
   * Apply one provider's sync answer to the saved copy of each addon it was asked about and save the
   * ones that changed. Runs without awaiting between the read and the write, so nothing saved in main
   * can land in between and be overwritten.
   */
  public applySync(request: ApplyAddonSyncRequest): AppliedAddonSync {
    const storedById = this.deps.repository.getByIds(request.addons.map((sent) => sent.id));
    const addons = request.addons.map((sent) => storedById.get(sent.id) ?? sent);

    const { changed, ...applied } = applyAddonSync({ ...request, addons }, this.deps.log);
    this.deps.repository.saveAll(changed.filter((addon) => storedById.has(addon.id)));
    return applied;
  }

  private getInstallation(installationId: string): WowInstallation {
    const installation = this.deps.getInstallations().find((i) => i.id === installationId);
    if (!installation) {
      throw new Error(`installation not found: ${installationId}`);
    }
    return installation;
  }

  private async markGitFolders(addonFolders: AddonFolder[]): Promise<void> {
    for (const addonFolder of addonFolders) {
      const directories = await this.deps.listDirectories(addonFolder.path);
      if (directories.some((dir) => dir.toLowerCase() === ".git")) {
        addonFolder.ignoreReason = "git_repo";
      }
    }
  }

  private async setFingerprints(addonFolders: AddonFolder[]): Promise<void> {
    const sources = this.deps.fingerprintSources;
    const results = await this.deps.getFingerprints({ filePaths: addonFolders.map((af) => af.path), sources });
    const resultsByPath = new Map(results.map((result) => [result.path, result]));

    for (const addonFolder of addonFolders) {
      const result = resultsByPath.get(addonFolder.path);
      addonFolder.wowUpScanResults = result?.wowup;
      if (sources.includes("curseforge")) {
        addonFolder.cfScanResults = result?.curseforge;
      }
    }
  }
}
