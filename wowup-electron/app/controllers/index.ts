import { randomUUID } from "crypto";
import { app, BrowserWindow, net, powerMonitor } from "electron";
import * as Store from "electron-store";
import * as log from "electron-log/main";
import * as fsp from "fs/promises";
import * as Handlebars from "handlebars";
import * as path from "path";
import { Addon } from "wowup-lib-core";

import { getShell } from "../../../wowup-shell/contract/shell-api";
import { AddonController } from "./addon.controller";
import { AddonProviderController } from "./addon-provider.controller";
import { AddonProviderRegistry } from "../services/addon-providers/addon-provider-registry";
import { AddonInstallController } from "./addon-install.controller";
import { AddonMaintenanceController } from "./addon-maintenance.controller";
import { AddonUpdateController } from "./addon-update.controller";
import { AddonSyncController } from "./scan/addon-sync.controller";
import { AddonInstallService } from "../services/addons/addon-install.service";
import { AddonDependencies } from "../services/addons/addon-dependencies";
import { AddonInstallQueue, AddonInstallQueueHost } from "../services/addons/addon-install-queue";
import { AddonInstaller } from "../services/addons/addon-installer";
import { UserProviderState } from "../services/addon-providers/addon-provider-registry";
import { prepareDownloadsFolder } from "../services/download/downloads-folder";
import { downloadFile } from "../services/download/file-download";
import { AddonMaintenanceService } from "../services/addons/addon-maintenance.service";
import { AddonProviderChanger } from "../services/addons/addon-provider-changer";
import { AddonRepository } from "../services/addons/addon-repository";
import { AddonSyncService } from "../services/addons/addon-sync.service";
import { AddonUpdateCounter } from "../services/addons/addon-update-counter";
import { AddonUpdateService } from "../services/addons/addon-update.service";
import { WowUpDataAddonService } from "../services/addons/wowup-data-addon.service";
import { WtfService } from "../services/wtf/wtf.service";
import { WtfController } from "./wtf.controller";
import { getAssetPath } from "../bundle-paths";
import {
  copyPath,
  getDirTree,
  getLastModifiedFileDate,
  readFileInZip,
  remove,
  unzipFile,
  zipFile,
} from "../file.utils";
import { AddonFolderService } from "../services/warcraft/addon-folder.service";
import {
  ADDON_MIGRATION_VERSION_KEY,
  ADDON_PROVIDERS_KEY,
  BLIZZARD_AGENT_PATH_KEY,
  IPC_ADDON_INSTALL_EVENT,
  IPC_ADDON_SCAN_EVENT,
  IPC_ADDON_SYNC_EVENT,
  IPC_ADDON_UPDATE_COUNTS_EVENT,
  IPC_ADDONS_REMOVED_EVENT,
  USE_SYMLINK_MODE_PREFERENCE_KEY,
} from "../../src/common/constants";
import { MenuConfig } from "../../src/common/wowup/models";
import { WagoAdsController } from "./wago-ads.controller";
import { IpcController } from "./ipc-controller";
import { AppController } from "./app.controller";
import { MenuController } from "./menu.controller";
import { PushController } from "./push.controller";
import { WindowController } from "./window.controller";
import { FileSystemService } from "../services/files/file-system.service";
import { takePendingOpenUrls } from "../pending-open-urls";
import { MetricsController } from "./metrics/metrics.controller";
import { WarcraftController } from "./warcraft/warcraft.controller";
import { WarcraftInstallationController } from "./warcraft/warcraft-installation.controller";
import { TocService } from "../services/toc/toc.service";
import { WagoAdViewService } from "../services/ads/wago-ad-view.service";
import { WagoCmpWindowService } from "../services/ads/wago-cmp-window.service";
import { ProcessMetricsService } from "../services/metrics/process-metrics";
import { getWebContentsLabels } from "../services/metrics/web-contents-labels";
import { sampleWindow } from "../services/metrics/window-sample";
import { AddonScanService } from "../services/scan/addon-scan.service";
import { nodeHashAlgorithms } from "../services/scan/hash-algorithms";
import { InstallationDiscoveryService } from "../services/warcraft/installation-discovery.service";
import { InstalledAddonsService } from "../services/warcraft/installed-addons.service";
import { WarcraftInstallationService } from "../services/warcraft/warcraft-installation.service";
import { WarcraftPlatformWin } from "../services/warcraft/warcraft-platform.win";
import { WarcraftPlatformMac } from "../services/warcraft/warcraft-platform.mac";
import { WarcraftPlatformLinux } from "../services/warcraft/warcraft-platform.linux";
import { decodeProducts, WarcraftPlatform } from "../services/warcraft/warcraft-platform.service";
import { AppEnv } from "../env/environment";
import * as platform from "../platform";
import { getInstallId } from "../preferences";
import { wagoHandler } from "../wago-handler";

export interface ControllerDeps {
  window: BrowserWindow;
  onMenuReady: (config: MenuConfig) => void;
  addonStore: Store;
  preferenceStore: Store;
  sensitiveStore: Store;
}

async function listDirectories(dirPath: string): Promise<string[]> {
  const entries = await fsp.readdir(dirPath, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

/** Unlike file.utils' `exists`, says nothing when the path isn't there: that's the usual answer here */
async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function getPlatformImpl(): WarcraftPlatform {
  if (platform.isWin) return new WarcraftPlatformWin();
  if (platform.isMac) return new WarcraftPlatformMac();
  if (platform.isLinux) return new WarcraftPlatformLinux();
  throw new Error("Unsupported platform");
}

/** Found once, then remembered in the preferences */
async function getBlizzardAgentPath(warcraftPlatform: WarcraftPlatform, preferenceStore: Store): Promise<string> {
  const stored = preferenceStore.get(BLIZZARD_AGENT_PATH_KEY) as string | undefined;
  if (stored) {
    return stored;
  }

  const agentPath = await warcraftPlatform.getBlizzardAgentPath();
  if (agentPath) {
    preferenceStore.set(BLIZZARD_AGENT_PATH_KEY, agentPath);
  }

  return agentPath;
}

/** The leftovers are from earlier runs, so a second window must not delete what this one is downloading */
let downloadsPrepared = false;

/** One for the whole app, a new window takes over what is still queued instead of starting its own */
let installQueue: AddonInstallQueue | undefined;
/**
 * The last providers built. Installs use these rather than the controller's, which has none from the
 * window closing until a new page has sent its config, while the queue carries on.
 */
let latestProviders: AddonProviderRegistry | undefined;
/** The upkeep of the saved addons, once per app start: a reloaded page or a new window waits for the same run */
let startupMaintenance: Promise<void> | undefined;

/**
 * Composition root for the main process.
 *
 * Controllers are ipc adapters and nothing else: everything they need is built here and handed to
 * them, so what talks to what is answerable by reading this function. Note that this runs per
 * window, not once per app — `createWindow` can run again — so anything built here lives and dies
 * with that window.
 */
export function registerControllers(deps: ControllerDeps): void {
  const tocService = new TocService();

  const metricsService = new ProcessMetricsService({
    getAppMetrics: () => app.getAppMetrics(),
    getWindowSample: () => sampleWindow(deps.window),
    getProcessLabels: () => getWebContentsLabels(),
    flavor: AppEnv.buildFlavor,
    log,
  });

  const addonRepository = new AddonRepository(deps.addonStore);
  const installationService = new WarcraftInstallationService(deps.preferenceStore);
  const scanService = new AddonScanService({ hashes: nodeHashAlgorithms, log });
  const fileSystemService = new FileSystemService(log);
  const addonFolderService = new AddonFolderService(tocService, fileSystemService);

  const warcraftPlatform = getPlatformImpl();
  const discoveryService = new InstallationDiscoveryService({
    installations: installationService,
    getBlizzardAgentPath: () => getBlizzardAgentPath(warcraftPlatform, deps.preferenceStore),
    getInstalledProducts: async (agentPath) =>
      warcraftPlatform.resolveProducts(await decodeProducts(agentPath), agentPath),
    getExecutableName: (clientType) => warcraftPlatform.getExecutableName(clientType),
    newId: () => randomUUID(),
    log,
  });
  const installedAddonsService = new InstalledAddonsService({
    getInstallations: () => installationService.getAll(),
    getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
    listAddons: (addonFolderPath) => addonFolderService.listAddons(addonFolderPath),
    getAllTocs: (baseDir, folderNames, clientType) => tocService.getAllTocs(baseDir, folderNames, clientType),
  });

  const syncService = new AddonSyncService({
    repository: addonRepository,
    getInstallations: () => installationService.getAll(),
    getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
    listAddons: (addonFolderPath, scanSymlinks) => addonFolderService.listAddons(addonFolderPath, scanSymlinks),
    // Saved as the string "true"/"false", like every scalar preference
    getScanSymlinks: () => String(deps.preferenceStore.get(USE_SYMLINK_MODE_PREFERENCE_KEY)) === "true",
    // Only the overwolf flavor has curseforge, the one provider that matches on its own fingerprint
    fingerprintSources: AppEnv.buildFlavor === "ow" ? ["wowup", "curseforge"] : ["wowup"],
    listDirectories,
    getFingerprints: (request) => scanService.scanFolders(request),
    getLatestDirUpdateTime: (dirPath) => getLastModifiedFileDate(dirPath),
    newId: () => randomUUID(),
    getProviders: () => providerController.registry,
    onScanEvent: (event) => {
      if (!deps.window.isDestroyed()) {
        deps.window.webContents.send(IPC_ADDON_SCAN_EVENT, event);
      }
    },
    onSyncEvent: (event) => {
      if (!deps.window.isDestroyed()) {
        deps.window.webContents.send(IPC_ADDON_SYNC_EVENT, event);
      }
    },
    log,
  });

  // Where addon zips are downloaded to, and the only folder an install unzips from
  const downloadsFolderPath = path.join(app.getPath("userData"), "downloads");
  if (!downloadsPrepared) {
    downloadsPrepared = true;
    prepareDownloadsFolder(downloadsFolderPath, log).catch((e) => log.error("[Downloads] cleanup failed", e));
  }
  const removeFile = async (filePath: string) => {
    if (await pathExists(filePath)) {
      await remove(filePath);
    }
  };

  const installService = new AddonInstallService({
    repository: addonRepository,
    getInstallations: () => installationService.getAll(),
    getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
    getAllTocs: (baseDir, folderNames, clientType) => tocService.getAllTocs(baseDir, folderNames, clientType),
    downloadsFolderPath,
    fs: {
      pathExists,
      listDirectories,
      copy: (sourcePath, destinationPath) => copyPath(sourcePath, destinationPath),
      remove: removeFile,
      unzip: (zipFilePath, outputFolder) => unzipFile(zipFilePath, outputFolder),
    },
    newId: () => randomUUID(),
    now: () => new Date(),
    log,
  });

  const installer = new AddonInstaller({
    getProviders: () => latestProviders,
    installService,
    applySync: (request) => syncService.applySync(request),
    download: (options) => downloadFile(options, { net, log }),
    getInstallations: () => installationService.getAll(),
    getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
    getFingerprints: (request) => scanService.scanFolders(request),
    downloadsFolderPath,
    removeFile,
    delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log,
  });

  const dependencies = new AddonDependencies({
    getProviders: () => latestProviders,
    getInstallations: () => installationService.getAll(),
    getInstalledAddons: (installationId) => addonRepository.getAllForInstallation(installationId),
    newId: () => randomUUID(),
    log,
  });

  const dataAddonService = new WowUpDataAddonService({
    getInstallations: () => installationService.getAll(),
    getAddons: (installationId) => addonRepository.getAllForInstallation(installationId),
    getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
    getAssetPath,
    compileTemplate: (template) => {
      const render = Handlebars.compile(template);
      return (data) => render(data);
    },
    fs: {
      pathExists,
      createDirectory: async (dirPath) => {
        await fsp.mkdir(dirPath, { recursive: true });
      },
      readFile: (filePath) => fsp.readFile(filePath, { encoding: "utf-8" }),
      writeFile: (filePath, contents) => fsp.writeFile(filePath, contents, { encoding: "utf-8" }),
      copy: (sourcePath, destinationPath) => copyPath(sourcePath, destinationPath),
    },
    now: () => new Date(),
    log,
  });
  // Fire and forget: the data addon never holds up or fails what changed the addons
  const updateDataAddon = (installationIds?: string[]) => {
    const update = installationIds
      ? dataAddonService.updateForInstallations(installationIds)
      : dataAddonService.updateAll();
    update.catch((e) => log.error("[WowUpDataAddon] update failed", e));
  };

  const installQueueHost: AddonInstallQueueHost = {
    installer,
    dependencies,
    saveAddon: (addon) => addonRepository.saveAll([addon]),
    onEvent: (event) => {
      // The window can close mid-install; the install still finishes, there's just no one to tell
      if (!deps.window.isDestroyed()) {
        deps.window.webContents.send(IPC_ADDON_INSTALL_EVENT, event);
      }
    },
    onInstalled: (installationId) => {
      if (installationId) {
        updateDataAddon([installationId]);
      }
    },
    log,
  };
  if (installQueue) {
    installQueue.connect(installQueueHost);
  } else {
    installQueue = new AddonInstallQueue(installQueueHost);
  }

  const queue = installQueue;
  /** For removals the page didn't ask for one by one; what it removes itself is in that call's answer */
  const sendAddonsRemoved = (addons: Addon[]) => {
    if (!deps.window.isDestroyed()) {
      deps.window.webContents.send(IPC_ADDONS_REMOVED_EVENT, addons);
    }
  };
  const providerChanger = new AddonProviderChanger({
    repository: addonRepository,
    getInstallations: () => installationService.getAll(),
    getProviders: () => latestProviders,
    install: (request) => queue.install(request),
    forget: async (addon) => {
      const { removedAddons } = await installService.removeAddon({
        addon,
        removeDependencies: false,
        removeDirectories: false,
      });
      sendAddonsRemoved(removedAddons);
      if (addon.installationId) {
        updateDataAddon([addon.installationId]);
      }
    },
    newId: () => randomUUID(),
  });
  const maintenanceService = new AddonMaintenanceService({
    repository: addonRepository,
    getInstallations: () => installationService.getAll(),
    getProviders: () => latestProviders,
    scan: (installationId) => syncService.scan({ installationId, save: false }),
    getTocs: (installationId, folderNames) => installedAddonsService.getTocs(installationId, folderNames),
    appVersion: getShell().bundle.version,
    getMigratedVersion: () => deps.preferenceStore.get(ADDON_MIGRATION_VERSION_KEY),
    setMigratedVersion: (version) => deps.preferenceStore.set(ADDON_MIGRATION_VERSION_KEY, version),
    onRemoved: sendAddonsRemoved,
    log,
  });
  const updateService = new AddonUpdateService({
    syncAll: async () => {
      await syncService.syncAll();
      updateDataAddon();
    },
    getAutoUpdateAddons: () => addonRepository.getAutoUpdateEnabled(),
    refreshGameVersions: () => discoveryService.refreshGameVersions(),
    getInstallations: () => installationService.getAll(),
    install: (request) => queue.install(request),
    log,
  });
  const updateCounter = new AddonUpdateCounter({
    getAddons: () => addonRepository.getAll(),
    // The store's own event, so it doesn't matter which service saved. Not onDidAnyChange,
    // which reads the whole file again after every write.
    onStoreChange: (listener) => {
      deps.addonStore.events.on("change", listener);
      return () => deps.addonStore.events.off("change", listener);
    },
    onCounts: (counts) => {
      if (!deps.window.isDestroyed()) {
        deps.window.webContents.send(IPC_ADDON_UPDATE_COUNTS_EVENT, counts);
      }
    },
    log,
  });

  const wtfService = new WtfService({
    getInstallations: () => installationService.getAll(),
    backupRoot: path.join(app.getPath("userData"), "wtf_backups"),
    fs: {
      pathExists,
      createDirectory: async (dirPath) => {
        await fsp.mkdir(dirPath, { recursive: true });
      },
      listDirectories: (dirPath) => fileSystemService.listDirectories(dirPath),
      listFiles: (dirPath, filter) => fileSystemService.listFiles(dirPath, filter),
      statFiles: (filePaths) => fileSystemService.statFiles(filePaths),
      getDirectoryTree: (dirPath, includeHash) => getDirTree(dirPath, { includeHash }),
      writeFile: (filePath, contents) => fsp.writeFile(filePath, contents, { encoding: "utf-8" }),
      rename: (srcPath, destPath) => fsp.rename(srcPath, destPath),
      remove: (filePath) => remove(filePath),
      zip: async (srcPath, zipPath) => {
        await zipFile(srcPath, zipPath);
      },
      unzip: (zipPath, outputFolder) => unzipFile(zipPath, outputFolder),
      readFileInZip: (zipPath, filePath) => readFileInZip(zipPath, filePath),
    },
    now: () => Date.now(),
    log,
  });

  // The overwolf flavor renders its ad through the overwolf sdk.
  const adView = AppEnv.buildFlavor === "wago" ? new WagoAdViewService(deps.window) : undefined;

  const providerController = new AddonProviderController((config) => {
    latestProviders = new AddonProviderRegistry({
      config,
      // Chromium's network stack, so proxies and certificates work as they did for the renderer
      fetch: (url, init) => net.fetch(url, init),
      installId: getInstallId(),
      platform: process.platform,
      getAddonFolderPath: (installation) => addonFolderService.getAddonFolderPath(installation),
      listTocFiles: (dirPath) => tocService.listTocFiles(dirPath),
      parseToc: (tocPath) => tocService.parse(tocPath),
      getLatestDirUpdateTime: (dirPath) => getLastModifiedFileDate(dirPath),
      newId: () => randomUUID(),
      getSecret: (key) => deps.sensitiveStore.get(key),
      onSecretChange: (key, listener) => deps.sensitiveStore.onDidChange(key, (value) => listener(value)),
      onWagoToken: (listener) => wagoHandler.onToken(listener),
      onPowerResume: (listener) => {
        powerMonitor.on("resume", listener);
        return () => powerMonitor.off("resume", listener);
      },
      reloadAd: () => adView?.reload(),
      // The renderer saves these (WowUpService.setAddonProviderState); main only reads them
      getUserProviderStates: () => (deps.preferenceStore.get(ADDON_PROVIDERS_KEY) as UserProviderState[]) ?? [],
      log,
    });
    return latestProviders;
  });

  const controllers: IpcController[] = [
    new AddonController(addonRepository),
    providerController,
    new AddonMaintenanceController(maintenanceService, () => (startupMaintenance ??= maintenanceService.runStartup())),
    new AddonInstallController(queue, dependencies, installService, providerChanger, (installationIds) =>
      updateDataAddon(installationIds),
    ),
    new AddonUpdateController(updateService, updateCounter),
    new WarcraftController(warcraftPlatform, installedAddonsService, pathExists),
    new WarcraftInstallationController(installationService, discoveryService, (installationId) =>
      maintenanceService.forgetInstallation(installationId),
    ),
    new WtfController(wtfService),
    new AddonSyncController(
      syncService,
      () => metricsService.logRendererMemory("renderers after scan"),
      () => updateDataAddon(),
    ),
    // Registered on every flavor on purpose: a resource report is only actionable if the ow numbers
    // can be held against the wago ones.
    new MetricsController(metricsService),
    new AppController(takePendingOpenUrls, log, () => dataAddonService.whenIdle()),
    new WindowController(deps.window, deps.preferenceStore),
    new MenuController(deps.window, deps.onMenuReady),
    new PushController(),
  ];

  // The overwolf flavor renders its ad through the overwolf sdk.
  if (adView) {
    const cmpWindow = new WagoCmpWindowService(deps.window, (visible) => adView.setCmpOpen(visible));
    controllers.push(new WagoAdsController(deps.window, adView, cmpWindow));
  }

  for (const controller of controllers) {
    controller.register();
  }

  // One teardown path for the whole set, rather than each controller hand-rolling its own listener.
  deps.window.once("closed", () => {
    for (const controller of controllers) {
      try {
        controller.dispose?.();
      } catch (e) {
        log.error("[controllers] failed to dispose a controller", e);
      }
    }
  });
}
