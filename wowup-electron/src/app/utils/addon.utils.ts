import { orderBy, filter } from "lodash";
import { Addon, AddonDependency, AddonDependencyType, AddonExternalId } from "wowup-lib-core";

// Moved to src/common so the main process can use them, re-exported so call sites keep their imports
export { getFileTargetVersions, toInterfaceVersion } from "../../common/addons/game-versions";
export * from "../../common/addons/update-rules";

/** Whether an external id's provider can be switched to in this build, see AddonProviderFactory.isProviderAvailable */
export type ProviderAvailability = (providerName: string) => boolean;

/**
 * Every provider the addon can be switched to, plus its own. Ids for providers this build does not
 * ship or the user turned off (e.g. CurseForge ids from tocs on the wago build) are left out, picking
 * one could only fail.
 */
export function getAllProviders(addon: Addon, isAvailable: ProviderAvailability = () => true): AddonExternalId[] {
  const available = filter(
    addon.externalIds,
    (extId) => extId.providerName === addon.providerName || isAvailable(extId.providerName),
  );
  return orderBy(available, ["providerName"], ["asc"]);
}

export function getProviders(addon: Addon, isAvailable?: ProviderAvailability): AddonExternalId[] {
  return filter(getAllProviders(addon, isAvailable), (extId) => extId.providerName !== addon.providerName);
}

export function hasMultipleProviders(addon: Addon, isAvailable?: ProviderAvailability): boolean {
  return getProviders(addon, isAvailable).length > 0;
}

export function getAddonDependencies(
  addon: Addon,
  dependencyType: AddonDependencyType | undefined = undefined,
): AddonDependency[] {
  if (dependencyType === undefined) {
    return addon.dependencies ?? [];
  }

  return filter(addon.dependencies, (dep) => dep.type === dependencyType);
}
