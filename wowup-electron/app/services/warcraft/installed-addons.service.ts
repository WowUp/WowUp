import * as path from "path";
import { AddonFolder, Toc, WowClientType, WowInstallation } from "wowup-lib-core";

export interface InstalledAddonsDeps {
  getInstallations: () => WowInstallation[];
  getAddonFolderPath: (installation: WowInstallation) => string;
  listAddons: (addonFolderPath: string) => Promise<AddonFolder[]>;
  getAllTocs: (baseDir: string, folderNames: string[], clientType: WowClientType) => Promise<Toc[]>;
}

/** What the UI asks about an installation's AddOns folder, by installation id and folder name */
export class InstalledAddonsService {
  public constructor(private readonly deps: InstalledAddonsDeps) {}

  public listAddons(installationId: string): Promise<AddonFolder[]> {
    return this.deps.listAddons(this.deps.getAddonFolderPath(this.getInstallation(installationId)));
  }

  /** The toc each of these folders loads on this installation's client; folders without one are left out */
  public getTocs(installationId: string, folderNames: string[]): Promise<Toc[]> {
    const installation = this.getInstallation(installationId);
    return this.deps.getAllTocs(this.deps.getAddonFolderPath(installation), folderNames, installation.clientType);
  }

  /** Only a folder directly in AddOns: the result is handed to the os to open */
  public getFolderPath(installationId: string, folderName: string): string {
    if (!folderName || folderName === "." || folderName === ".." || /[\\/]/.test(folderName)) {
      throw new Error(`Invalid addon folder: ${folderName}`);
    }

    return path.join(this.deps.getAddonFolderPath(this.getInstallation(installationId)), folderName);
  }

  private getInstallation(installationId: string): WowInstallation {
    const installation = this.deps.getInstallations().find((inst) => inst.id === installationId);
    if (!installation) {
      throw new Error(`Installation not found: ${installationId}`);
    }
    return installation;
  }
}
