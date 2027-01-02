import {
  IPC_ADDON_DEPENDENCY_DETAILS,
  IPC_ADDON_INSTALL,
  IPC_ADDON_INSTALL_STATUS,
  IPC_ADDON_REMOVE,
} from "../../src/common/constants";
import {
  AddonDependencyDetailsRequest,
  QueueInstallRequest,
  RemoveAddonRequest,
} from "../../src/common/models/addon-install";
import { AddonDependencies } from "../services/addons/addon-dependencies";
import { AddonInstallQueue } from "../services/addons/addon-install-queue";
import { AddonInstallService } from "../services/addons/addon-install.service";
import { ipcHandle, IpcController } from "./ipc-controller";

/** The queue reports its progress on IPC_ADDON_INSTALL_EVENT, see `AddonInstallQueueHost.onEvent` */
export class AddonInstallController implements IpcController {
  /**
   * @param onAddonsRemoved told which installations a removal touched, once it is done.
   * Not awaited: what it does (the data addon) must not hold up or fail the removal.
   */
  public constructor(
    private readonly _queue: AddonInstallQueue,
    private readonly _dependencies: AddonDependencies,
    private readonly _installService: AddonInstallService,
    private readonly _onAddonsRemoved: (installationIds: string[]) => void = () => undefined,
  ) {}

  public register(): void {
    ipcHandle(IPC_ADDON_INSTALL, (_evt, request: QueueInstallRequest) => this._queue.install(request));
    ipcHandle(IPC_ADDON_INSTALL_STATUS, () => this._queue.getStatus());
    ipcHandle(IPC_ADDON_DEPENDENCY_DETAILS, (_evt, request: AddonDependencyDetailsRequest) =>
      this._dependencies.getDetails(request),
    );
    ipcHandle(IPC_ADDON_REMOVE, async (_evt, request: RemoveAddonRequest) => {
      const result = await this._installService.removeAddon(request);
      const ids = result.removedAddons.map((addon) => addon.installationId).filter((id): id is string => !!id);
      if (ids.length > 0) {
        this._onAddonsRemoved([...new Set(ids)]);
      }
      return result;
    });
  }
}
