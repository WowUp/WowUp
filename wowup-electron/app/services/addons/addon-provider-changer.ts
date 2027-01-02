import { Addon, AddonProvider, WowInstallation } from "wowup-lib-core";

import { createAddon } from "../../../src/common/addons/create-addon";
import { getLatestFile } from "../../../src/common/addons/search-results";
import { ERROR_ADDON_ALREADY_INSTALLED } from "../../../src/common/constants";
import { QueueInstallRequest, SetAddonProviderRequest } from "../../../src/common/models/addon-install";
import { AddonRepository } from "./addon-repository";

export interface AddonProviderChangerDeps {
  repository: Pick<AddonRepository, "getById" | "getByExternalId">;
  getInstallations: () => WowInstallation[];
  /** Undefined until the renderer has sent the providers' config */
  getProviders: () => { getProvider(providerName: string): AddonProvider | undefined } | undefined;
  install: (request: QueueInstallRequest) => Promise<unknown>;
  /** Forget the addon but leave its folders, the new one is in them */
  forget: (addon: Addon) => Promise<void>;
  newId: () => string;
}

/** Swaps an addon for the same one from another provider */
export class AddonProviderChanger {
  /** The changes going on, by the id of the addon being replaced */
  private readonly _active = new Map<string, Promise<void>>();

  public constructor(private readonly deps: AddonProviderChangerDeps) {}

  /**
   * Resolves once the new addon and the dependencies it is missing are installed. The old one is only
   * forgotten then, so it is still there when the lookup or the install fails. Asking again while an
   * addon is being changed waits for that change.
   */
  public setProvider(request: SetAddonProviderRequest): Promise<void> {
    const active = this._active.get(request.addonId);
    if (active !== undefined) {
      return active;
    }

    const change = this.change(request).finally(() => this._active.delete(request.addonId));
    this._active.set(request.addonId, change);
    return change;
  }

  private async change({ addonId, externalId, providerName }: SetAddonProviderRequest): Promise<void> {
    const oldAddon = this.deps.repository.getById(addonId);
    if (!oldAddon) {
      throw new Error(`Addon not found: ${addonId}`);
    }

    const installation = this.deps.getInstallations().find((inst) => inst.id === oldAddon.installationId);
    if (!installation) {
      throw new Error(`Installation not found: ${oldAddon.installationId ?? ""}`);
    }

    const provider = this.deps.getProviders()?.getProvider(providerName);
    if (!provider) {
      throw new Error(`Provider not found: ${providerName}`);
    }

    if (this.deps.repository.getByExternalId(externalId, providerName, installation.id)) {
      throw new Error(ERROR_ADDON_ALREADY_INSTALLED);
    }

    const searchResult = await provider.getById(externalId, installation);
    const file = getLatestFile(searchResult, installation.defaultAddonChannelType);
    if (!searchResult || !file) {
      throw new Error(`External addon not found: ${providerName}|${externalId}`);
    }

    await this.deps.install({
      addon: createAddon(this.deps.newId(), searchResult, file, installation),
      originalAddon: oldAddon,
      installType: "install",
      saveFirst: true,
    });
    await this.deps.forget(oldAddon);
  }
}
