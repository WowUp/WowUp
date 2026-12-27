import * as path from "path";
import { Addon, WowInstallation } from "wowup-lib-core";

import {
  WOWUP_ADDON_FOLDER_NAME,
  WOWUP_ASSET_FOLDER_NAME,
  WOWUP_DATA_ADDON_FOLDER_NAME,
} from "../../../src/common/constants";
import { toInterfaceVersion } from "../../../src/common/addons/game-versions";
import { WowUpDataAddonData } from "../../../src/common/models/wowup-data-addon";

/** Fills a compiled template with the data */
export type RenderTemplate = (data: WowUpDataAddonData) => string;

export interface WowUpDataAddonFileSystem {
  pathExists: (filePath: string) => Promise<boolean>;
  createDirectory: (dirPath: string) => Promise<void>;
  readFile: (filePath: string) => Promise<string>;
  writeFile: (filePath: string, contents: string) => Promise<void>;
  copy: (sourcePath: string, destinationPath: string) => Promise<void>;
}

export interface WowUpDataAddonServiceDeps {
  getInstallations: () => WowInstallation[];
  getAddons: (installationId: string) => Addon[];
  getAddonFolderPath: (installation: WowInstallation) => string;
  /** Where a bundled asset lives, from its path under the assets folder */
  getAssetPath: (...segments: string[]) => string;
  compileTemplate: (template: string) => RenderTemplate;
  fs: WowUpDataAddonFileSystem;
  now: () => Date;
  log: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
}

/** Rendered from `<name>.hbs` in the assets every time */
const TEMPLATE_FILES = ["data.lua", "wowup_data_addon.toc"];
/** Copied once; left alone when already there */
const RAW_FILES = ["ldbicon.tga"];

/**
 * Keeps `wowup_data_addon` up to date: the folder the WowUp in-game addon reads its list of available
 * updates from. Only written for installations that have the WowUp addon installed.
 */
export class WowUpDataAddonService {
  private readonly _templates = new Map<string, RenderTemplate>();

  private readonly _running = new Set<Promise<void>>();

  private _activeUpdateAll?: Promise<void>;

  public constructor(private readonly deps: WowUpDataAddonServiceDeps) {}

  /**
   * Every installation, each on its own: one failing doesn't stop the rest. A call while one runs shares
   * it, as every caller of a shared sync asks for one when it ends.
   */
  public updateAll(): Promise<void> {
    this._activeUpdateAll ??= this.track(this.runUpdateAll()).finally(() => {
      this._activeUpdateAll = undefined;
    });
    return this._activeUpdateAll;
  }

  private async runUpdateAll(): Promise<void> {
    for (const installation of this.deps.getInstallations()) {
      await this.updateSafe(installation);
    }
  }

  public updateForInstallations(installationIds: string[]): Promise<void> {
    return this.track(this.runUpdateForInstallations(installationIds));
  }

  /** Resolves once no update is running. Quitting drops writes that are still going, so it waits for this */
  public async whenIdle(): Promise<void> {
    while (this._running.size > 0) {
      await Promise.allSettled(this._running);
    }
  }

  private async track(update: Promise<void>): Promise<void> {
    this._running.add(update);
    try {
      await update;
    } finally {
      this._running.delete(update);
    }
  }

  private async runUpdateForInstallations(installationIds: string[]): Promise<void> {
    const ids = new Set(installationIds);
    for (const installation of this.deps.getInstallations().filter((inst) => ids.has(inst.id))) {
      await this.updateSafe(installation);
    }
  }

  private async updateSafe(installation: WowInstallation): Promise<void> {
    try {
      await this.update(installation);
    } catch (e) {
      this.deps.log.error(`[WowUpDataAddon] failed to update ${installation.displayName}`, e);
    }
  }

  private async update(installation: WowInstallation): Promise<void> {
    const addons = this.deps.getAddons(installation.id);
    const wowUpAddon = addons.find((addon) => addon.installedFolderList?.includes(WOWUP_ADDON_FOLDER_NAME));
    if (!wowUpAddon) {
      return;
    }

    await this.write(installation, {
      updatesAvailable: addons.filter(canUpdate).map((addon) => ({
        name: addon.name,
        currentVersion: addon.installedVersion ?? "",
        newVersion: addon.latestVersion ?? "",
      })),
      generatedAt: this.deps.now().toString(),
      interfaceVersion: this.getInterfaceVersion(wowUpAddon),
      wowUpAddonName: wowUpAddon.installedFolders ?? "",
      wowUpAddonVersion: wowUpAddon.installedVersion ?? "",
    });
  }

  private getInterfaceVersion(wowUpAddon: Addon): string {
    try {
      return toInterfaceVersion(wowUpAddon.gameVersion?.[0] ?? "");
    } catch (e) {
      this.deps.log.error("[WowUpDataAddon] no interface version", e);
      return "";
    }
  }

  private async write(installation: WowInstallation, data: WowUpDataAddonData): Promise<void> {
    const { fs } = this.deps;
    const dataAddonPath = path.join(this.deps.getAddonFolderPath(installation), WOWUP_DATA_ADDON_FOLDER_NAME);
    if (!(await fs.pathExists(dataAddonPath))) {
      await fs.createDirectory(dataAddonPath);
    }

    for (const fileName of TEMPLATE_FILES) {
      const render = await this.getTemplate(fileName);
      await fs.writeFile(path.join(dataAddonPath, fileName), render(data));
    }

    for (const fileName of RAW_FILES) {
      const destination = path.join(dataAddonPath, fileName);
      if (await fs.pathExists(destination)) {
        continue;
      }
      await fs.copy(this.deps.getAssetPath(WOWUP_ASSET_FOLDER_NAME, fileName), destination);
    }

    this.deps.log.info(`[WowUpDataAddon] wrote ${dataAddonPath}`);
  }

  private async getTemplate(fileName: string): Promise<RenderTemplate> {
    let render = this._templates.get(fileName);
    if (!render) {
      const template = await this.deps.fs.readFile(this.deps.getAssetPath(WOWUP_ASSET_FOLDER_NAME, `${fileName}.hbs`));
      render = this.deps.compileTemplate(template);
      this._templates.set(fileName, render);
    }
    return render;
  }
}

/** Updates the in-game addon should list: ones WowUp won't install on its own */
function canUpdate(addon: Addon): boolean {
  return !addon.isIgnored && !addon.autoUpdateEnabled && addon.latestVersion !== addon.installedVersion;
}
