import { Injectable, NgZone } from "@angular/core";
import { Addon } from "wowup-lib-core";

import {
  IPC_ADDON_DEPENDENCY_DETAILS,
  IPC_ADDON_INSTALL,
  IPC_ADDON_INSTALL_EVENT,
  IPC_ADDON_INSTALL_STATUS,
  IPC_ADDON_REMOVE,
  IPC_ADDON_SET_PROVIDER,
  IPC_ADDONS_REMOVED_EVENT,
} from "../../../common/constants";
import {
  AddonDependencyDetail,
  AddonDependencyDetailsRequest,
  AddonInstallEvent,
  InstalledAddonFile,
  QueueInstallRequest,
  RemoveAddonRequest,
  RemovedAddons,
  SetAddonProviderRequest,
} from "../../../common/models/addon-install";

import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class AddonInstallApiService {
  public constructor(
    private readonly _electronService: ElectronService,
    private readonly _ngZone: NgZone,
  ) {}

  /** Queue an addon; resolves once it and the dependencies it was missing are installed */
  public install(request: QueueInstallRequest): Promise<InstalledAddonFile> {
    return this._electronService.invoke(IPC_ADDON_INSTALL, request);
  }

  /** Every install's progress, including the ones main starts by itself; returns the unsubscribe */
  public onInstallEvent(listener: (event: AddonInstallEvent) => void): () => void {
    return this._electronService.on(IPC_ADDON_INSTALL_EVENT, listener);
  }

  /** The last event of everything main has queued or running */
  public getInstallStatus(): Promise<AddonInstallEvent[]> {
    return this._electronService.invoke(IPC_ADDON_INSTALL_STATUS);
  }

  /** The name of each dependency, and whether it is installed */
  public getDependencyDetails(request: AddonDependencyDetailsRequest): Promise<AddonDependencyDetail[]> {
    return this._electronService.invoke(IPC_ADDON_DEPENDENCY_DETAILS, request);
  }

  /** Delete an addon's folders and forget it, plus its dependencies when asked */
  public removeAddon(request: RemoveAddonRequest): Promise<RemovedAddons> {
    return this._electronService.invoke(IPC_ADDON_REMOVE, request);
  }

  /** Replace an addon with the same one from another provider; resolves once that one is installed */
  public setProvider(request: SetAddonProviderRequest): Promise<void> {
    return this._electronService.invoke(IPC_ADDON_SET_PROVIDER, request);
  }

  /** Addons main forgot by itself, not the ones `removeAddon` answers with; returns the unsubscribe */
  public onAddonsRemoved(listener: (addons: Addon[]) => void): () => void {
    // Ipc events arrive outside the zone, where the page would only show them at its next change detection
    return this._electronService.on(IPC_ADDONS_REMOVED_EVENT, (addons: Addon[]) =>
      this._ngZone.run(() => listener(addons)),
    );
  }
}
