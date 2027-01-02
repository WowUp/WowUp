/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-unsafe-argument */
import { Subject } from "rxjs";
import {
  Addon,
  AddonChannelType,
  AddonDependencyType,
  AddonProvider,
  AddonSearchResult,
  AddonSearchResultFile,
  GenericProviderError,
  WowClientType,
  WowInstallation,
} from "wowup-lib-core";

import { AddonUpdateEvent } from "../../models/wowup/addon-update-event";
import { AnalyticsService } from "../analytics/analytics.service";
import { AddonStorageService } from "../storage/addon-storage.service";
import { WarcraftInstallationService } from "../warcraft/warcraft-installation.service";
import { WarcraftService } from "../warcraft/warcraft.service";
import { WowUpService } from "../wowup/wowup.service";
import { AddonSyncApiService } from "../api/addon-sync-api.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";
import { AddonScanError, AddonSyncError } from "../../errors";
import { AddonScanEvent, AddonSyncEvent } from "../../../common/models/addon-scan";
import { QueueInstallRequest } from "../../../common/models/addon-install";
import { AddonInstallService } from "./addon-install.service";
import { AddonService, DependencyInstallEvent, ScanUpdate, ScanUpdateType } from "./addon.service";
import { AddonProviderFactory } from "./addon.provider.factory";

describe("AddonService", () => {
  let installation: WowInstallation;
  let provider: jasmine.SpyObj<AddonProvider>;

  let addonStorage: jasmine.SpyObj<AddonStorageService>;
  let addonInstallService: jasmine.SpyObj<AddonInstallService>;
  let analyticsService: jasmine.SpyObj<AnalyticsService>;
  let warcraftService: jasmine.SpyObj<WarcraftService>;
  let warcraftInstallationService: jasmine.SpyObj<WarcraftInstallationService>;
  let addonProviderFactory: jasmine.SpyObj<AddonProviderFactory>;
  let wowUpService: jasmine.SpyObj<WowUpService>;
  let syncApi: jasmine.SpyObj<AddonSyncApiService>;
  /** What main's scan events reach, as the service subscribed to them */
  let scanEventListener: (event: AddonScanEvent) => void;
  let syncEventListener: (event: AddonSyncEvent) => void;
  let installApi: jasmine.SpyObj<AddonInstallApiService>;

  /** Addons saved to storage, as getAllForInstallationIdAsync returns them. */
  let installed: Addon[];
  /** Every install main was asked for, in order. */
  let requested: QueueInstallRequest[];

  let service: AddonService;

  function createFile(overrides: Partial<AddonSearchResultFile> = {}): AddonSearchResultFile {
    return {
      externalId: "5001",
      channelType: AddonChannelType.Stable,
      version: "1.2.0",
      folders: ["Baganator"],
      gameVersion: "110200",
      downloadUrl: "https://example.test/baganator.zip",
      releaseDate: new Date("2026-09-01"),
      dependencies: [],
      ...overrides,
    };
  }

  function createSearchResult(overrides: Partial<AddonSearchResult> = {}): AddonSearchResult {
    return {
      externalId: "1001",
      name: "Baganator",
      author: "plusmouse",
      thumbnailUrl: "",
      externalUrl: "https://example.test/baganator",
      providerName: "Curse",
      downloadCount: 100,
      files: [createFile()],
      ...overrides,
    } as AddonSearchResult;
  }

  function createAddon(overrides: Partial<Addon> = {}): Addon {
    return {
      id: "addon-1",
      name: "Baganator",
      providerName: "Curse",
      externalId: "1001",
      latestVersion: "1.2.0",
      downloadUrl: "https://example.test/baganator.zip",
      clientType: WowClientType.Retail,
      channelType: AddonChannelType.Stable,
      installationId: installation.id,
      installedFolderList: [],
      isIgnored: false,
      autoUpdateEnabled: false,
      autoUpdateNotificationsEnabled: false,
      screenshotUrls: [],
      ...overrides,
    } as Addon;
  }

  beforeEach(() => {
    installation = {
      id: "install-1",
      clientType: WowClientType.Retail,
      location: "wow/_retail_/Wow.exe",
      label: "Retail",
      displayName: "Retail",
      selected: true,
      defaultAddonChannelType: AddonChannelType.Stable,
      defaultAutoUpdate: true,
    };

    provider = jasmine.createSpyObj<AddonProvider>("AddonProvider", ["getById", "getAll", "isValidAddonId"], {
      name: "Curse",
    });
    provider.isValidAddonId.and.returnValue(true);

    addonStorage = jasmine.createSpyObj<AddonStorageService>("AddonStorageService", [
      "setAsync",
      "removeAsync",
      "getByExternalIdAsync",
      "getAvailableForUpdate",
      "getAllForInstallationIdAsync",
      "getAutoUpdateEnabled",
    ]);
    addonStorage.getAutoUpdateEnabled.and.resolveTo([]);
    installed = [];
    addonStorage.setAsync.and.callFake((_key, value) => {
      installed = [...installed.filter((a) => a.id !== value.id), value];
      return Promise.resolve();
    });
    addonStorage.getAllForInstallationIdAsync.and.callFake((id) =>
      Promise.resolve(installed.filter((a) => a.installationId === id)),
    );
    addonStorage.removeAsync.and.resolveTo();
    addonStorage.getByExternalIdAsync.and.resolveTo(undefined);
    addonStorage.getAvailableForUpdate.and.resolveTo([]);

    requested = [];
    addonInstallService = jasmine.createSpyObj<AddonInstallService>("AddonInstallService", ["install"], {
      addonInstalled$: new Subject<AddonUpdateEvent>().asObservable(),
      installError$: new Subject<Error>().asObservable(),
      dependencyInstall$: new Subject<DependencyInstallEvent>().asObservable(),
      installing$: new Subject<boolean>().asObservable(),
    });
    addonInstallService.install.and.callFake((request) => {
      requested.push(request);
      return Promise.resolve();
    });

    analyticsService = jasmine.createSpyObj<AnalyticsService>("AnalyticsService", ["trackAction"]);

    warcraftService = jasmine.createSpyObj<WarcraftService>("WarcraftService", ["getAddonTocs"]);
    warcraftService.getAddonTocs.and.resolveTo([]);

    warcraftInstallationService = jasmine.createSpyObj<WarcraftInstallationService>(
      "WarcraftInstallationService",
      ["getWowInstallation", "getWowInstallationsAsync", "refreshGameVersions"],
      {
        wowInstallations$: new Subject<WowInstallation[]>().asObservable(),
        legacyInstallationSrc$: new Subject<WowInstallation[]>().asObservable(),
      },
    );
    warcraftInstallationService.getWowInstallation.and.callFake((id) =>
      id === installation.id ? installation : undefined,
    );
    warcraftInstallationService.getWowInstallationsAsync.and.callFake(() => Promise.resolve([installation]));
    warcraftInstallationService.refreshGameVersions.and.callFake(() => Promise.resolve([installation]));

    addonProviderFactory = jasmine.createSpyObj<AddonProviderFactory>("AddonProviderFactory", [
      "getProvider",
      "getEnabledAddonProviders",
      "getProviderNames",
      "getNonRescanProviderNames",
    ]);
    addonProviderFactory.getProvider.and.callFake(((name: string) => (name === "Curse" ? provider : undefined)) as any);
    addonProviderFactory.getEnabledAddonProviders.and.returnValue([]);
    addonProviderFactory.getProviderNames.and.returnValue(["Curse"]);
    addonProviderFactory.getNonRescanProviderNames.and.returnValue(["GitHub"]);

    wowUpService = jasmine.createSpyObj<WowUpService>("WowUpService", ["getUseSymlinkMode"]);
    wowUpService.getUseSymlinkMode.and.resolveTo(false);

    syncApi = jasmine.createSpyObj<AddonSyncApiService>("AddonSyncApiService", [
      "prepareScan",
      "scan",
      "onScanEvent",
      "syncAll",
      "onSyncEvent",
    ]);
    syncApi.onScanEvent.and.callFake((listener) => {
      scanEventListener = listener;
      return () => undefined;
    });
    syncApi.onSyncEvent.and.callFake((listener) => {
      syncEventListener = listener;
      return () => undefined;
    });
    syncApi.syncAll.and.resolveTo();
    syncApi.prepareScan.and.resolveTo({ addonFolders: [] });
    syncApi.scan.and.resolveTo([]);

    installApi = jasmine.createSpyObj<AddonInstallApiService>("AddonInstallApiService", [
      "removeAddon",
      "getDependencyDetails",
    ]);
    installApi.removeAddon.and.callFake((request) => Promise.resolve({ removedAddons: [request.addon] }));

    service = new AddonService(
      addonStorage,
      addonInstallService,
      analyticsService,
      warcraftService,
      wowUpService,
      warcraftInstallationService,
      addonProviderFactory,
      syncApi,
      installApi,
    );
  });

  describe("getRequiredDependencies", () => {
    it("should return only required dependencies", () => {
      const addon = createAddon({
        dependencies: [
          { externalAddonId: "1", type: AddonDependencyType.Required },
          { externalAddonId: "2", type: AddonDependencyType.Optional },
          { externalAddonId: "3", type: AddonDependencyType.Embedded },
          { externalAddonId: "4", type: AddonDependencyType.Other },
          { externalAddonId: "5", type: AddonDependencyType.Required },
        ],
      });

      expect(service.getRequiredDependencies(addon).map((d) => d.externalAddonId)).toEqual(["1", "5"]);
    });

    it("should return an empty list when the addon has no dependencies", () => {
      expect(service.getRequiredDependencies(createAddon({ dependencies: undefined }))).toEqual([]);
    });
  });

  describe("installAddon and updateAddon", () => {
    it("should ask main to install, without saving the addon up front", async () => {
      const addon = createAddon();
      const onUpdate = jasmine.createSpy("onUpdate");

      await service.installAddon(addon, onUpdate);

      expect(addonInstallService.install).toHaveBeenCalledOnceWith({ addon, installType: "install" }, onUpdate);
      expect(addonStorage.setAsync).not.toHaveBeenCalled();
    });

    it("should ask main to update", async () => {
      const addon = createAddon();

      await service.updateAddon(addon);

      expect(requested).toEqual([{ addon, installType: "update" }]);
    });

    it("should reject when the install fails", async () => {
      addonInstallService.install.and.rejectWith(new Error("bad zip"));

      await expectAsync(service.installAddon(createAddon())).toBeRejectedWithError("bad zip");
    });
  });

  describe("processAutoUpdates", () => {
    function createPendingUpdate(overrides: Partial<Addon> = {}): Addon {
      return createAddon({
        autoUpdateEnabled: true,
        installedVersion: "1.1.0",
        latestVersion: "1.2.0",
        gameVersion: ["12.1.5"],
        ...overrides,
      });
    }

    beforeEach(() => {
      installation.gameVersion = "12.1.5";
    });

    it("updates addons whose release the installation can run", async () => {
      const addon = createPendingUpdate();
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([addon]);
      expect(result.skipped).toEqual([]);
      expect(requested.map((item) => item.addon)).toEqual([addon]);
    });

    it("holds back an update that needs a newer game version than the installation runs", async () => {
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([]);
      expect(result.skipped).toEqual([addon]);
      expect(requested).toEqual([]);
    });

    it("still updates the compatible addons in the same pass", async () => {
      const tooNew = createPendingUpdate({ id: "too-new", externalId: "1", gameVersion: ["12.1.7"] });
      const fine = createPendingUpdate({ id: "fine", externalId: "2", gameVersion: ["12.1.5"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([tooNew, fine]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([fine]);
      expect(result.skipped).toEqual([tooNew]);
    });

    it("updates once the user ignored the mismatch for the current game version", async () => {
      installation.ignoredCompatibilityVersion = "12.1.5";
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([addon]);
      expect(result.skipped).toEqual([]);
    });

    it("holds back again after the installation is patched to another game version", async () => {
      installation.ignoredCompatibilityVersion = "12.1.5";
      installation.gameVersion = "12.1.6";
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.skipped).toEqual([addon]);
    });

    it("updates when the game version of the installation is unknown", async () => {
      installation.gameVersion = undefined;
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([addon]);
    });

    it("updates when the release does not say which game version it targets", async () => {
      const addon = createPendingUpdate({ gameVersion: undefined });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([addon]);
    });

    it("does not hold back updates on a PTR installation", async () => {
      installation.clientType = WowClientType.RetailPtr;
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.updated).toEqual([addon]);
    });

    it("reads the game versions again before deciding", async () => {
      await service.processAutoUpdates();

      expect(warcraftInstallationService.refreshGameVersions).toHaveBeenCalledTimes(1);
    });

    it("decides with the stored game version when it cannot be refreshed", async () => {
      warcraftInstallationService.refreshGameVersions.and.rejectWith(new Error("no product.db"));
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      addonStorage.getAutoUpdateEnabled.and.resolveTo([addon]);

      const result = await service.processAutoUpdates();

      expect(result.skipped).toEqual([addon]);
    });
  });

  // Main runs the sync, see app/services/addons/addon-sync.service.spec.ts
  describe("syncAllClients", () => {
    it("should ask main to sync and mark the service busy meanwhile", async () => {
      const syncing: boolean[] = [];
      service.syncing$.subscribe((value) => syncing.push(value));
      const actions: string[] = [];
      service.addonAction$.subscribe((action) => actions.push(action.type));

      await service.syncAllClients();

      expect(syncApi.syncAll).toHaveBeenCalledTimes(1);
      expect(syncing).toEqual([false, true, false]);
      expect(actions).toEqual(["sync"]);
    });

    it("should not throw when the sync fails, and still clear the busy state", async () => {
      syncApi.syncAll.and.rejectWith(new Error("Addon providers are not initialized"));
      const syncing: boolean[] = [];
      service.syncing$.subscribe((value) => syncing.push(value));

      await service.syncAllClients();

      expect(syncing[syncing.length - 1]).toBeFalse();
    });

    it("should refresh whether any updates are available once the sync is done", async () => {
      await service.syncAllClients();
      const before = addonStorage.getAvailableForUpdate.calls.count();
      addonStorage.getAvailableForUpdate.and.resolveTo([createAddon()]);
      const available: boolean[] = [];
      service.anyUpdatesAvailable$.subscribe((value) => available.push(value));

      await service.syncAllClients();

      expect(addonStorage.getAvailableForUpdate.calls.count()).toBeGreaterThan(before);
      expect(available[available.length - 1]).toBeTrue();
    });
  });

  describe("sync events", () => {
    function reportedErrors(): AddonSyncError[] {
      const reported: AddonSyncError[] = [];
      service.syncError$.subscribe((e) => reported.push(e));
      return reported;
    }

    it("should report a failure with the installation's name and the revived error", () => {
      const reported = reportedErrors();

      syncEventListener({
        type: "syncError",
        providerName: "Curse",
        installationId: installation.id,
        addonName: "Baganator",
        error: { kind: "provider", name: "GenericProviderError", message: "gone" },
      });

      expect(reported.length).toBe(1);
      expect(reported[0]).toBeInstanceOf(AddonSyncError);
      expect([reported[0].providerName, reported[0].installationName, reported[0].addonName]).toEqual([
        "Curse",
        "Retail",
        "Baganator",
      ]);
      expect(reported[0].innerError).toBeInstanceOf(GenericProviderError);
    });

    it("should report an addon main found no file for, without an inner error", () => {
      const reported = reportedErrors();

      syncEventListener({
        type: "syncError",
        providerName: "Curse",
        installationId: installation.id,
        addonName: "Baganator",
      });

      expect(reported.map((e) => [e.addonName, e.providerName, e.installationName, e.innerError])).toEqual([
        ["Baganator", "Curse", "Retail", undefined],
      ]);
    });

    it("should report a failure for an installation it doesn't know with an empty name", () => {
      const reported = reportedErrors();

      syncEventListener({ type: "syncError", providerName: "Curse", installationId: "gone" });

      expect(reported.map((e) => e.installationName)).toEqual([""]);
    });

    it("should ignore the start and complete events", () => {
      const reported = reportedErrors();

      syncEventListener({ type: "start" });
      syncEventListener({ type: "complete" });

      expect(reported).toEqual([]);
    });
  });

  describe("getAddon", () => {
    it("should build an addon from the provider result and its latest file", async () => {
      const file = createFile({
        dependencies: [
          { externalAddonId: "2002", type: AddonDependencyType.Required },
          { externalAddonId: "3003", type: AddonDependencyType.Optional },
        ],
      });
      provider.getById.and.resolveTo(createSearchResult({ files: [file] }));

      const addon = await service.getAddon("1001", "Curse", installation).toPromise();

      expect(provider.getById).toHaveBeenCalledWith("1001", installation);
      expect(addon).toEqual(
        jasmine.objectContaining({
          name: "Baganator",
          externalId: "1001",
          providerName: "Curse",
          latestVersion: "1.2.0",
          downloadUrl: file.downloadUrl,
          externalLatestReleaseId: "5001",
          installationId: installation.id,
          clientType: WowClientType.Retail,
          autoUpdateEnabled: true,
          dependencies: [
            { externalAddonId: "2002", type: AddonDependencyType.Required },
            { externalAddonId: "3003", type: AddonDependencyType.Optional },
          ],
        }),
      );
      expect(addon?.id).toEqual(jasmine.any(String));
    });

    it("should pick the newest file in the installation's channel", async () => {
      provider.getById.and.resolveTo(
        createSearchResult({
          files: [
            createFile({ version: "1.0.0", releaseDate: new Date("2026-01-01") }),
            createFile({
              version: "1.3.0-beta",
              channelType: AddonChannelType.Beta,
              releaseDate: new Date("2026-10-01"),
            }),
            createFile({ version: "1.2.0", releaseDate: new Date("2026-09-01") }),
          ],
        }),
      );

      const addon = await service.getAddon("1001", "Curse", installation).toPromise();

      expect(addon?.latestVersion).toEqual("1.2.0");
    });

    it("should return undefined when the provider finds nothing", async () => {
      provider.getById.and.resolveTo(undefined);

      const addon = await service.getAddon("1001", "Curse", installation).toPromise();

      expect(addon).toBeUndefined();
    });

    it("should throw when the provider is missing", () => {
      expect(() => service.getAddon("1001", "Nope", installation)).toThrowError(/Provider not found/);
    });
  });

  describe("installPotentialAddon", () => {
    it("should install the latest file and carry its dependencies onto the addon", async () => {
      const searchResult = createSearchResult({
        files: [
          createFile({
            dependencies: [
              { externalAddonId: "2002", type: AddonDependencyType.Required },
              { externalAddonId: "3003", type: AddonDependencyType.Embedded },
            ],
          }),
        ],
      });

      await service.installPotentialAddon(searchResult, installation);

      expect(requested.length).toEqual(1);
      expect(requested[0].installType).toEqual("install");
      expect(requested[0].addon.externalId).toEqual("1001");
      expect(requested[0].addon.dependencies).toEqual([
        { externalAddonId: "2002", type: AddonDependencyType.Required },
        { externalAddonId: "3003", type: AddonDependencyType.Embedded },
      ]);
    });

    it("should install the requested file instead of the latest one", async () => {
      const target = createFile({ version: "0.9.0", downloadUrl: "https://example.test/old.zip" });

      await service.installPotentialAddon(createSearchResult(), installation, undefined, target);

      expect(requested[0].addon.latestVersion).toEqual("0.9.0");
      expect(requested[0].addon.downloadUrl).toEqual("https://example.test/old.zip");
    });

    it("should throw when the addon is already installed", async () => {
      addonStorage.getByExternalIdAsync.and.resolveTo(createAddon());

      await expectAsync(service.installPotentialAddon(createSearchResult(), installation)).toBeRejectedWithError(
        "Addon already installed",
      );
      expect(addonStorage.getByExternalIdAsync).toHaveBeenCalledWith("1001", "Curse", installation.id);
      expect(requested.length).toEqual(0);
    });

    it("should do nothing when the search result has no files", async () => {
      await service.installPotentialAddon(createSearchResult({ files: undefined }), installation);

      expect(requested.length).toEqual(0);
    });
  });

  describe("installBaseAddon", () => {
    it("should look the addon up and have main save it as it is queued", async () => {
      provider.getById.and.resolveTo(createSearchResult());

      const addon = await service.installBaseAddon("1001", "Curse", installation);

      expect(addon?.externalId).toEqual("1001");
      expect(requested.length).toEqual(1);
      expect(requested[0].addon).toBe(addon);
      expect(requested[0].saveFirst).toBeTrue();
    });

    it("should return undefined when the provider finds nothing", async () => {
      provider.getById.and.resolveTo(undefined);

      const addon = await service.installBaseAddon("1001", "Curse", installation);

      expect(addon).toBeUndefined();
      expect(requested.length).toEqual(0);
    });

    it("should throw when the addon is already installed", async () => {
      addonStorage.getByExternalIdAsync.and.resolveTo(createAddon());

      await expectAsync(service.installBaseAddon("1001", "Curse", installation)).toBeRejectedWithError(
        "Addon already installed",
      );
      expect(provider.getById).not.toHaveBeenCalled();
    });
  });

  describe("getDependencyDetails", () => {
    it("should ask main, naming the installation", async () => {
      const details = [{ externalAddonId: "2002", name: "Syndicator", installed: true }];
      installApi.getDependencyDetails.and.resolveTo(details);
      const dependencies = [{ externalAddonId: "2002", type: AddonDependencyType.Required }];

      expect(await service.getDependencyDetails(dependencies, "Curse", installation)).toEqual(details);
      expect(installApi.getDependencyDetails).toHaveBeenCalledOnceWith({
        dependencies,
        providerName: "Curse",
        installationId: installation.id,
      });
    });
  });

  describe("setProvider", () => {
    it("should save the new addon as it is queued, then forget the old one and leave its folders", async () => {
      provider.getById.and.resolveTo(createSearchResult({ externalId: "9009" }));
      const old = createAddon({ id: "old", providerName: "Wago" });

      await service.setProvider(old, "9009", "Curse", installation);

      expect(requested.length).toEqual(1);
      expect(requested[0].addon.externalId).toEqual("9009");
      expect(requested[0]).toEqual(
        jasmine.objectContaining({ originalAddon: old, installType: "install" as const, saveFirst: true }),
      );
      expect(installApi.removeAddon).toHaveBeenCalledOnceWith({
        addon: old,
        removeDependencies: false,
        removeDirectories: false,
      });
    });

    it("should keep the old addon when the install fails", async () => {
      provider.getById.and.resolveTo(createSearchResult({ externalId: "9009" }));
      addonInstallService.install.and.rejectWith(new Error("bad zip"));

      await expectAsync(
        service.setProvider(createAddon({ id: "old" }), "9009", "Curse", installation),
      ).toBeRejectedWithError("bad zip");
      expect(installApi.removeAddon).not.toHaveBeenCalled();
    });
  });

  describe("removeAddon", () => {
    it("should ask main to remove the addon", async () => {
      const addon = createAddon({ installedFolderList: ["Baganator"] });

      await service.removeAddon(addon);

      expect(installApi.removeAddon).toHaveBeenCalledWith({
        addon,
        removeDependencies: false,
        removeDirectories: true,
      });
    });

    it("should pass the dependency and folder choices through", async () => {
      const addon = createAddon();

      await service.removeAddon(addon, true, false);

      expect(installApi.removeAddon).toHaveBeenCalledWith({
        addon,
        removeDependencies: true,
        removeDirectories: false,
      });
    });

    it("should emit and track every addon main removed", async () => {
      const dependency = createAddon({ id: "dep-1", name: "Syndicator", externalId: "2002" });
      installApi.removeAddon.and.callFake((request) => Promise.resolve({ removedAddons: [request.addon, dependency] }));
      const removed: string[] = [];
      service.addonRemoved$.subscribe((id) => removed.push(id));

      await service.removeAddon(createAddon(), true);

      expect(removed).toEqual(["addon-1", "dep-1"]);
      expect(analyticsService.trackAction).toHaveBeenCalledTimes(2);
    });

    it("should emit nothing when main left the addon alone", async () => {
      installApi.removeAddon.and.resolveTo({ removedAddons: [] });
      const removed: string[] = [];
      service.addonRemoved$.subscribe((id) => removed.push(id));

      await service.removeAddon(createAddon());

      expect(removed).toEqual([]);
    });

    it("should reject when main's remove fails", async () => {
      installApi.removeAddon.and.rejectWith(new Error("Failed to remove all directories"));

      await expectAsync(service.removeAddon(createAddon())).toBeRejectedWithError("Failed to remove all directories");
    });
  });

  describe("scanning", () => {
    it("should ask main for a saving scan and announce it", async () => {
      const scanned = [createAddon({ id: "scanned" })];
      syncApi.scan.and.resolveTo(scanned);
      const actions: string[] = [];
      service.addonAction$.subscribe((action) => actions.push(action.type));

      const addons = await service.rescanInstallation(installation);

      expect(syncApi.scan).toHaveBeenCalledWith({ installationId: installation.id, save: true, joinRunning: false });
      expect(addons).toBe(scanned);
      expect(actions).toEqual(["scan"]);
    });

    it("should share a running scan when nothing is saved yet", async () => {
      addonStorage.getAllForInstallationIdAsync.and.resolveTo([]);

      await service.getAddons(installation);

      expect(syncApi.scan).toHaveBeenCalledWith({ installationId: installation.id, save: true, joinRunning: true });
    });

    it("should not scan when addons are saved", async () => {
      addonStorage.getAllForInstallationIdAsync.and.resolveTo([createAddon()]);

      await service.getAddons(installation);

      expect(syncApi.scan).not.toHaveBeenCalled();
    });

    it("should turn main's scan events into scan updates", () => {
      const updates: ScanUpdate[] = [];
      service.scanUpdate$.subscribe((update) => updates.push(update));
      // It replays the latest update to a new subscriber
      updates.length = 0;

      scanEventListener({ installationId: installation.id, type: "start" });
      scanEventListener({ installationId: installation.id, type: "folders", totalCount: 12 });
      scanEventListener({ installationId: installation.id, type: "complete" });

      expect(updates).toEqual([
        { type: ScanUpdateType.Start },
        { type: ScanUpdateType.Update, currentCount: 0, totalCount: 12 },
        { type: ScanUpdateType.Complete },
      ]);
    });

    it("should report a provider that failed to scan, with its error rebuilt", () => {
      const errors: AddonScanError[] = [];
      service.scanError$.subscribe((error) => errors.push(error));

      scanEventListener({
        installationId: installation.id,
        type: "providerError",
        providerName: "Curse",
        error: { kind: "error", name: "Error", message: "down" },
      });

      expect(errors.length).toBe(1);
      expect(errors[0].providerName).toBe("Curse");
      expect(errors[0].innerError?.message).toBe("down");
    });
  });
});
