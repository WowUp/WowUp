import { Addon, AddonDependency, AddonProvider, AddonSearchResultFile, WowInstallation } from "wowup-lib-core";

import {
  createAddon,
  findInstalledDependency,
  getRequiredDependencies,
  hasClaimedFolder,
} from "../../../src/common/addons/create-addon";
import { getLatestFile } from "../../../src/common/addons/search-results";
import { AddonDependencyDetail, AddonDependencyDetailsRequest } from "../../../src/common/models/addon-install";
import { ProviderLookup } from "../addon-providers/addon-provider-registry";

export interface AddonDependenciesDeps {
  /** Undefined until the renderer has sent the providers' config */
  getProviders: () => ProviderLookup | undefined;
  getInstallations: () => WowInstallation[];
  getInstalledAddons: (installationId: string) => Addon[];
  newId: () => string;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
}

/** A dependency to install, holding its key in the pending set until whoever asked for it is done with it */
export interface ResolvedDependency {
  pendingKey: string;
  addon: Addon;
}

/** Works out which of an addon's dependencies are missing, and what to install for them. */
export class AddonDependencies {
  public constructor(private readonly deps: AddonDependenciesDeps) {}

  /**
   * The required dependencies of the addon that need installing, looked up with its own provider all at
   * once. One that can't be found is logged and left out. So is one whose key is already in
   * `pendingKeys`: the install pulling it in will finish it.
   */
  public async resolveMissing(addon: Addon, pendingKeys: Set<string>): Promise<ResolvedDependency[]> {
    const providerName = addon.providerName ?? "";
    const installation = this.deps.getInstallations().find((i) => i.id === addon.installationId);
    const provider = this.deps.getProviders()?.getProvider(providerName);
    if (!installation || !provider) {
      this.deps.log.warn(`[InstallDependencies] ${addon.name}: installation or provider not found`);
      return [];
    }

    const installedAddons = this.deps.getInstalledAddons(installation.id);

    const lookups = await Promise.all(
      getRequiredDependencies(addon).map(async (dependency) => {
        const pendingKey = `${installation.id}|${providerName}|${dependency.externalAddonId}`;
        if (pendingKeys.has(pendingKey)) {
          return undefined;
        }

        pendingKeys.add(pendingKey);
        try {
          const found = await this.find(dependency, provider, providerName, installation, addon, installedAddons);
          return { pendingKey, found };
        } catch (e) {
          this.deps.log.error(
            `[InstallDependencies] ${addon.name}: failed to resolve ${dependency.externalAddonId}`,
            e,
          );
          return { pendingKey, found: undefined };
        }
      }),
    );

    // Folders a dependency earlier in the list installs count as taken, so two of them never install the same one
    const claimedFolders = installedAddons.flatMap((ia) => ia.installedFolderList ?? []);
    const resolved: ResolvedDependency[] = [];
    for (const lookup of lookups) {
      if (!lookup) {
        continue;
      }

      const { pendingKey, found } = lookup;
      if (!found || hasClaimedFolder(found.file, claimedFolders)) {
        pendingKeys.delete(pendingKey);
        continue;
      }
      resolved.push({ pendingKey, addon: found.addon });
      claimedFolders.push(...(found.file.folders ?? []));
    }

    return resolved;
  }

  /**
   * The name of each dependency and whether it is already installed, in the order given.
   * Installed addons are used first, the rest are fetched from the provider in a single call.
   * A dependency the provider cannot resolve falls back to its id for a name.
   */
  public async getDetails(request: AddonDependencyDetailsRequest): Promise<AddonDependencyDetail[]> {
    const { dependencies, providerName, installationId } = request;
    if (!dependencies.length) {
      return [];
    }

    const installedAddons = this.deps.getInstalledAddons(installationId);
    const details = dependencies.map(({ externalAddonId }): AddonDependencyDetail => {
      const installedAddon = findInstalledDependency(externalAddonId, providerName, installedAddons);
      return {
        externalAddonId,
        name: installedAddon?.name ?? externalAddonId,
        installed: installedAddon !== undefined,
      };
    });

    const unresolved = details.filter((detail) => !detail.installed);
    const installation = this.deps.getInstallations().find((i) => i.id === installationId);
    const provider = this.deps.getProviders()?.getProvider(providerName);
    if (!unresolved.length || !installation || !provider) {
      return details;
    }

    try {
      const { searchResults } = await provider.getAll(
        installation,
        unresolved.map((detail) => detail.externalAddonId),
      );
      const installedFolders = installedAddons.flatMap((ia) => ia.installedFolderList ?? []);

      for (const detail of unresolved) {
        const searchResult = searchResults.find((sr) => sr.externalId === detail.externalAddonId);
        if (!searchResult) {
          continue;
        }

        detail.name = searchResult.name;
        // Same check resolveMissing uses, so the dialog agrees with what an install would do
        const latestFile = getLatestFile(searchResult, installation.defaultAddonChannelType);
        detail.installed = hasClaimedFolder(latestFile, installedFolders);
      }
    } catch (e) {
      this.deps.log.error(`[DependencyDetails] failed to resolve dependencies`, e);
    }

    return details;
  }

  /** The addon to install for a dependency, or undefined when it is already present or cannot be found */
  private async find(
    dependency: AddonDependency,
    provider: AddonProvider,
    providerName: string,
    installation: WowInstallation,
    parent: Addon,
    installedAddons: Addon[],
  ): Promise<{ addon: Addon; file: AddonSearchResultFile } | undefined> {
    if (findInstalledDependency(dependency.externalAddonId, providerName, installedAddons)) {
      return undefined;
    }

    const searchResult = await provider.getById(dependency.externalAddonId, installation);
    const file = getLatestFile(searchResult, installation.defaultAddonChannelType);
    if (!searchResult || !file) {
      this.deps.log.warn(`[InstallDependencies] ${parent.name}: dependency not found ${dependency.externalAddonId}`);
      return undefined;
    }

    return { addon: createAddon(this.deps.newId(), searchResult, file, installation), file };
  }
}
