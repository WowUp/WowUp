import { Injectable } from "@angular/core";

import {
  IPC_ADDON_DEPENDENCY_DETAILS,
  IPC_ADDON_INSTALL,
  IPC_ADDON_INSTALL_EVENT,
  IPC_ADDON_INSTALL_STATUS,
  IPC_ADDON_REMOVE,
} from "../../../common/constants";
import {
  AddonDependencyDetail,
  AddonDependencyDetailsRequest,
  AddonInstallEvent,
  InstalledAddonFile,
  QueueInstallRequest,
  RemoveAddonRequest,
  RemovedAddons,
} from "../../../common/models/addon-install";

import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class AddonInstallApiService {
  public constructor(private readonly _electronService: ElectronService) {}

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
}
