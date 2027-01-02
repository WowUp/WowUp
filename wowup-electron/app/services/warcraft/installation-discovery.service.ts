import * as path from "path";
import { AddonChannelType, getEnumName, InstalledProduct, WowClientType, WowInstallation } from "wowup-lib-core";

import { getWowClientFolderName, normalizeInstallationPath } from "./installation-path";

/** Stands in a label for the client's translated name, which only the renderer knows */
const DEFAULT_NAME_TOKEN = "{defaultName}";

export interface InstallationStore {
  getAll: () => WowInstallation[];
  add: (installation: WowInstallation) => WowInstallation[];
  setGameVersions: (gameVersions: Record<string, string>) => WowInstallation[];
}

export interface InstallationDiscoveryDeps {
  installations: InstallationStore;
  /** Where Battle.net keeps its product.db, empty when it isn't installed */
  getBlizzardAgentPath: () => Promise<string>;
  getInstalledProducts: (agentPath: string) => Promise<InstalledProduct[]>;
  getExecutableName: (clientType: WowClientType) => string;
  newId: () => string;
  log: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
}

/** Finds the World of Warcraft clients Battle.net installed, and the game version each one is on */
export class InstallationDiscoveryService {
  public constructor(private readonly deps: InstallationDiscoveryDeps) {}

  /** Adds every client Battle.net knows about that isn't stored yet, then refreshes the game versions */
  public async importInstallations(): Promise<WowInstallation[]> {
    const products = await this.getProducts();

    for (const product of products) {
      const installations = this.deps.installations.getAll();
      const location = this.getProductPath(product);
      const key = normalizeInstallationPath(location);
      if (installations.some((inst) => normalizeInstallationPath(inst.location) === key)) {
        continue;
      }

      const sameTypeCount = installations.filter((inst) => inst.clientType === product.clientType).length;
      const label = sameTypeCount > 0 ? `${DEFAULT_NAME_TOKEN} ${sameTypeCount + 1}` : DEFAULT_NAME_TOKEN;

      this.deps.log.info(`[InstallationDiscovery] adding ${location}`);
      this.deps.installations.add({
        id: this.deps.newId(),
        clientType: product.clientType,
        label,
        // The renderer shows its own translated name; this one is what the logs get
        displayName: label.replace(DEFAULT_NAME_TOKEN, getEnumName(WowClientType, product.clientType)),
        location,
        selected: false,
        defaultAddonChannelType: AddonChannelType.Stable,
        defaultAutoUpdate: false,
      });
    }

    return this.applyGameVersions(products);
  }

  /**
   * Re-reads the installed game version of every installation from Battle.net's product.db.
   * Installations product.db does not know about are cleared, so a stale version never lingers.
   */
  public async refreshGameVersions(): Promise<WowInstallation[]> {
    return this.applyGameVersions(await this.getProducts());
  }

  private applyGameVersions(products: InstalledProduct[]): WowInstallation[] {
    const versionsByPath = new Map<string, string>();
    for (const product of products) {
      if (product.gameVersion) {
        versionsByPath.set(normalizeInstallationPath(this.getProductPath(product)), product.gameVersion);
      }
    }

    const gameVersions: Record<string, string> = {};
    for (const installation of this.deps.installations.getAll()) {
      const gameVersion = versionsByPath.get(normalizeInstallationPath(installation.location));
      if (gameVersion) {
        gameVersions[installation.id] = gameVersion;
      }
    }

    return this.deps.installations.setGameVersions(gameVersions);
  }

  /** One product per client type, the last one listed */
  private async getProducts(): Promise<InstalledProduct[]> {
    const agentPath = await this.deps.getBlizzardAgentPath();
    if (!agentPath) {
      this.deps.log.info("[InstallationDiscovery] no Battle.net agent path");
      return [];
    }

    const products = await this.deps.getInstalledProducts(agentPath);
    return [...new Map(products.map((product) => [product.clientType, product])).values()];
  }

  private getProductPath(product: InstalledProduct): string {
    return path.join(
      product.location,
      getWowClientFolderName(product.clientType),
      this.deps.getExecutableName(product.clientType),
    );
  }
}
