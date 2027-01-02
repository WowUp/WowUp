// Shared by the renderer and the main process, so nothing here may depend on Angular or Electron.
import {
  Addon,
  AddonChannelType,
  AddonDependency,
  AddonDependencyType,
  AddonSearchResult,
  AddonSearchResultFile,
  getEnumName,
  getGameVersionList,
  WowInstallation,
} from "wowup-lib-core";

/** The addon to install for a provider's search result, as the given file describes it. Nothing is installed yet. */
export function createAddon(
  id: string,
  searchResult: AddonSearchResult,
  file: AddonSearchResultFile,
  installation: WowInstallation,
): Addon {
  return {
    id,
    name: searchResult.name,
    thumbnailUrl: searchResult.thumbnailUrl,
    latestVersion: file.version,
    clientType: installation.clientType,
    externalId: searchResult.externalId.toString(),
    gameVersion: getGameVersionList([file.gameVersion]),
    author: searchResult.author,
    downloadUrl: file.downloadUrl,
    externalUrl: searchResult.externalUrl,
    providerName: searchResult.providerName,
    channelType: installation.defaultAddonChannelType,
    isIgnored: false,
    autoUpdateEnabled: installation.defaultAutoUpdate,
    autoUpdateNotificationsEnabled: installation.defaultAutoUpdate,
    releasedAt: file.releaseDate,
    summary: searchResult.summary,
    screenshotUrls: searchResult.screenshotUrls,
    dependencies: Array.isArray(file.dependencies)
      ? file.dependencies.map(({ externalAddonId, type }) => ({ externalAddonId, type }))
      : [],
    externalChannel: getEnumName(AddonChannelType, file.channelType),
    isLoadOnDemand: false,
    externalLatestReleaseId: file.externalId,
    fundingLinks: Array.isArray(searchResult.fundingLinks) ? [...searchResult.fundingLinks] : [],
    latestChangelog: file.changelog,
    latestChangelogVersion: file.version,
    installationId: installation.id,
    installedFolderList: [],
  };
}

export function getRequiredDependencies(addon: Addon): AddonDependency[] {
  return Array.isArray(addon.dependencies)
    ? addon.dependencies.filter((dep) => dep.type === AddonDependencyType.Required)
    : [];
}

/** The installed addon that is this dependency: from the same provider, or carrying that provider's id for it */
export function findInstalledDependency(
  externalAddonId: string,
  providerName: string,
  installedAddons: Addon[],
): Addon | undefined {
  return installedAddons.find(
    (ia) =>
      (ia.providerName === providerName && ia.externalId === externalAddonId) ||
      !!ia.externalIds?.some((ext) => ext.providerName === providerName && ext.id === externalAddonId),
  );
}

/**
 * Whether any folder a dependency would install is already taken. The same folders may already be
 * installed under another provider, or by hand.
 */
export function hasClaimedFolder(file: AddonSearchResultFile | undefined, claimedFolders: string[]): boolean {
  return (file?.folders ?? []).some((folder) => claimedFolders.includes(folder));
}
