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
import { WarcraftInstallationService } from "../warcraft/warcraft-installation.service";
import { WarcraftService } from "../warcraft/warcraft.service";
import { AddonApiService } from "../api/addon-api.service";
import { AddonSyncApiService } from "../api/addon-sync-api.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";
import { AddonUpdateApiService } from "../api/addon-update-api.service";
import { AddonScanError, AddonSyncError } from "../../errors";
import { AddonScanEvent, AddonSyncEvent } from "../../../common/models/addon-scan";
import { QueueInstallRequest } from "../../../common/models/addon-install";
import { AddonUpdateCounts } from "../../../common/models/addon-update";
import { AddonInstallService } from "./addon-install.service";
import { AddonService, DependencyInstallEvent, ScanUpdate, ScanUpdateType } from "./addon.service";
import { AddonProviderFactory } from "./addon.provider.factory";

describe("AddonService", () => {
  let installation: WowInstallation;
  let provider: jasmine.SpyObj<AddonProvider>;

  let addonApi: jasmine.SpyObj<AddonApiService>;
  let addonInstallService: jasmine.SpyObj<AddonInstallService>;
  let analyticsService: jasmine.SpyObj<AnalyticsService>;
  let warcraftService: jasmine.SpyObj<WarcraftService>;
  let warcraftInstallationService: jasmine.SpyObj<WarcraftInstallationService>;
  let addonProviderFactory: jasmine.SpyObj<AddonProviderFactory>;
  let syncApi: jasmine.SpyObj<AddonSyncApiService>;
  /** What main's scan events reach, as the service subscribed to them */
  let scanEventListener: (event: AddonScanEvent) => void;
  let syncEventListener: (event: AddonSyncEvent) => void;
  let installApi: jasmine.SpyObj<AddonInstallApiService>;
  let removedListener: (addons: Addon[]) => void;
  let updateApi: jasmine.SpyObj<AddonUpdateApiService>;
  let countsListener: (counts: AddonUpdateCounts) => void;

  /** Addons saved to storage, as getAllForInstallation returns them. */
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

    addonApi = jasmine.createSpyObj<AddonApiService>("AddonApiService", [
      "updateSettings",
      "getByExternalId",
      "getAllForInstallation",
    ]);
    installed = [];
    addonApi.getAllForInstallation.and.callFake((id) =>
      Promise.resolve(installed.filter((a) => a.installationId === id)),
    );
    addonApi.getByExternalId.and.resolveTo(undefined);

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

    warcraftService = jasmine.createSpyObj<WarcraftService>("WarcraftService", ["showAddonFolder"]);

    warcraftInstallationService = jasmine.createSpyObj<WarcraftInstallationService>(
      "WarcraftInstallationService",
      ["getWowInstallation", "getWowInstallationsAsync", "reloadGameVersions"],
      {
        wowInstallations$: new Subject<WowInstallation[]>().asObservable(),
      },
    );
    warcraftInstallationService.getWowInstallation.and.callFake((id) =>
      id === installation.id ? installation : undefined,
    );
    warcraftInstallationService.getWowInstallationsAsync.and.callFake(() => Promise.resolve([installation]));
    warcraftInstallationService.reloadGameVersions.and.callFake(() => Promise.resolve([installation]));

    addonProviderFactory = jasmine.createSpyObj<AddonProviderFactory>("AddonProviderFactory", [
      "getProvider",
      "getEnabledAddonProviders",
    ]);
    addonProviderFactory.getProvider.and.callFake(((name: string) => (name === "Curse" ? provider : undefined)) as any);
    addonProviderFactory.getEnabledAddonProviders.and.returnValue([]);

    syncApi = jasmine.createSpyObj<AddonSyncApiService>("AddonSyncApiService", [
      "prepareScan",
      "scan",
      "onScanEvent",
      "syncAll",
      "onSyncEvent",
      "isSyncing",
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
    syncApi.isSyncing.and.resolveTo(false);
    syncApi.prepareScan.and.resolveTo({ addonFolders: [] });
    syncApi.scan.and.resolveTo([]);

    installApi = jasmine.createSpyObj<AddonInstallApiService>("AddonInstallApiService", [
      "removeAddon",
      "getDependencyDetails",
      "setProvider",
      "onAddonsRemoved",
    ]);
    installApi.setProvider.and.resolveTo();
    installApi.onAddonsRemoved.and.callFake((listener) => {
      removedListener = listener;
      return () => undefined;
    });
    installApi.removeAddon.and.callFake((request) => Promise.resolve({ removedAddons: [request.addon] }));

    updateApi = jasmine.createSpyObj<AddonUpdateApiService>("AddonUpdateApiService", [
      "runAutoUpdates",
      "findGameVersionMismatches",
      "getUpdateCounts",
      "onUpdateCounts",
    ]);
    updateApi.getUpdateCounts.and.resolveTo({ total: 0, byInstallation: {} });
    updateApi.onUpdateCounts.and.callFake((listener) => {
      countsListener = listener;
      return () => undefined;
    });

    service = createService();
  });

  function createService(): AddonService {
    return new AddonService(
      addonApi,
      addonInstallService,
      analyticsService,
      warcraftService,
      warcraftInstallationService,
      addonProviderFactory,
      syncApi,
      installApi,
      updateApi,
    );
  }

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
      expect(addonApi.updateSettings).not.toHaveBeenCalled();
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

  // Main decides what to update, see app/services/addons/addon-update.service.spec.ts
  describe("processAutoUpdates", () => {
    it("should return what main updated and pick up the game versions it read", async () => {
      const result = { updated: [createAddon()], skipped: [] };
      updateApi.runAutoUpdates.and.resolveTo(result);

      expect(await service.processAutoUpdates()).toBe(result);
      expect(warcraftInstallationService.reloadGameVersions).toHaveBeenCalledTimes(1);
      expect(syncApi.syncAll).not.toHaveBeenCalled();
    });

    it("should still return the result when the game versions can't be loaded", async () => {
      updateApi.runAutoUpdates.and.resolveTo({ updated: [], skipped: [] });
      warcraftInstallationService.reloadGameVersions.and.rejectWith(new Error("gone"));

      expect(await service.processAutoUpdates()).toEqual({ updated: [], skipped: [] });
    });
  });

  describe("findGameVersionMismatches", () => {
    it("should return the addons it was given, with the installation's translated name", async () => {
      const addon = createAddon();
      const fromMain = { ...installation, displayName: "{defaultName}", gameVersion: "12.1.5" };
      updateApi.findGameVersionMismatches.and.resolveTo([{ addon: { ...addon }, installation: fromMain }]);

      const mismatches = await service.findGameVersionMismatches([createAddon({ id: "other" }), addon]);

      expect(mismatches.length).toBe(1);
      expect(mismatches[0].addon).toBe(addon);
      expect(mismatches[0].installation).toEqual({ ...fromMain, displayName: "Retail" });
    });
  });

  describe("update counts", () => {
    const none = { total: 0, byInstallation: {} };
    const two = { total: 2, byInstallation: { "install-1": 2 } };

    it("should start with the counts main has", async () => {
      updateApi.getUpdateCounts.and.resolveTo(two);
      service = createService();
      await Promise.resolve();
      await Promise.resolve();

      const counts: AddonUpdateCounts[] = [];
      service.updateCounts$.subscribe((value) => counts.push(value));
      expect(counts).toEqual([two]);
    });

    it("should not put back an older answer after main sent newer counts", async () => {
      updateApi.getUpdateCounts.and.resolveTo(none);
      service = createService();
      countsListener(two);
      await Promise.resolve();
      await Promise.resolve();

      const counts: AddonUpdateCounts[] = [];
      service.updateCounts$.subscribe((value) => counts.push(value));
      expect(counts).toEqual([two]);
    });

    it("should tell whether there are any only when that changes", () => {
      const available: boolean[] = [];
      service.anyUpdatesAvailable$.subscribe((value) => available.push(value));

      countsListener(two);
      countsListener({ total: 1, byInstallation: { "install-1": 1 } });
      countsListener(none);

      expect(available).toEqual([false, true, false]);
    });
  });

  // Main runs the sync, see app/services/addons/addon-sync.service.spec.ts
  describe("syncing", () => {
    function syncingValues(): boolean[] {
      const values: boolean[] = [];
      service.syncing$.subscribe((value) => values.push(value));
      return values;
    }

    it("should be busy from main's start event to its complete event, whoever asked for the sync", () => {
      const syncing = syncingValues();

      syncEventListener({ type: "start" });
      syncEventListener({ type: "syncError", providerName: "Curse" });
      expect(syncing).toEqual([false, true]);

      syncEventListener({ type: "complete" });
      expect(syncing).toEqual([false, true, false]);
    });

    it("should be busy when a sync was already running as the page loaded", async () => {
      syncApi.isSyncing.and.resolveTo(true);
      service = createService();
      const syncing = syncingValues();
      await Promise.resolve();
      await Promise.resolve();

      expect(syncing).toEqual([false, true]);
    });

    it("should not stay busy when that sync ended before the answer came", async () => {
      syncApi.isSyncing.and.resolveTo(true);
      service = createService();
      const syncing = syncingValues();
      syncEventListener({ type: "complete" });
      await Promise.resolve();
      await Promise.resolve();

      expect(syncing[syncing.length - 1]).toBeFalse();
    });

    it("should not throw when the sync fails", async () => {
      syncApi.syncAll.and.rejectWith(new Error("Addon providers are not initialized"));

      await expectAsync(service.syncAllClients()).toBeResolved();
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
      addonApi.getByExternalId.and.resolveTo(createAddon());

      await expectAsync(service.installPotentialAddon(createSearchResult(), installation)).toBeRejectedWithError(
        "Addon already installed",
      );
      expect(addonApi.getByExternalId).toHaveBeenCalledWith("1001", "Curse", installation.id);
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
      addonApi.getByExternalId.and.resolveTo(createAddon());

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

  // Main looks the addon up and installs it, see app/services/addons/addon-provider-changer.spec.ts
  describe("setProvider", () => {
    it("should ask main, naming the addon", async () => {
      await service.setProvider(createAddon({ id: "old" }), "9009", "Curse");

      expect(installApi.setProvider).toHaveBeenCalledOnceWith({
        addonId: "old",
        externalId: "9009",
        providerName: "Curse",
      });
      expect(installApi.removeAddon).not.toHaveBeenCalled();
    });

    it("should reject when main couldn't change it", async () => {
      installApi.setProvider.and.rejectWith(new Error("bad zip"));

      await expectAsync(service.setProvider(createAddon(), "9009", "Curse")).toBeRejectedWithError("bad zip");
    });

    it("should reject without an addon", async () => {
      await expectAsync(service.setProvider(undefined, "9009", "Curse")).toBeRejectedWithError("Invalid addon");
    });
  });

  it("should emit and track the addons main removed by itself", () => {
    const removed: string[] = [];
    service.addonRemoved$.subscribe((id) => removed.push(id));

    removedListener([createAddon({ id: "a-1" }), createAddon({ id: "a-2" })]);

    expect(removed).toEqual(["a-1", "a-2"]);
    expect(analyticsService.trackAction).toHaveBeenCalledTimes(2);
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
    it("should ask main for a saving scan", async () => {
      const scanned = [createAddon({ id: "scanned" })];
      syncApi.scan.and.resolveTo(scanned);

      const addons = await service.rescanInstallation(installation);

      expect(syncApi.scan).toHaveBeenCalledWith({ installationId: installation.id, save: true, joinRunning: false });
      expect(addons).toBe(scanned);
    });

    it("should share a running scan when nothing is saved yet", async () => {
      addonApi.getAllForInstallation.and.resolveTo([]);

      await service.getAddons(installation);

      expect(syncApi.scan).toHaveBeenCalledWith({ installationId: installation.id, save: true, joinRunning: true });
    });

    it("should not scan when addons are saved", async () => {
      addonApi.getAllForInstallation.and.resolveTo([createAddon()]);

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
