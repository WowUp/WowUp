import { IPC_ADDON_INSTALL, IPC_ADDON_INSTALL_PROGRESS, IPC_ADDON_REMOVE } from "../../src/common/constants";
import { AddonInstallProgress, InstallAddonRequest, RemoveAddonRequest } from "../../src/common/models/addon-install";
import { AddonInstallService } from "../services/addons/addon-install.service";
import { AddonInstaller } from "../services/addons/addon-installer";
import { ipcHandle, IpcController } from "./ipc-controller";

export class AddonInstallController implements IpcController {
  /**
   * @param onAddonsChanged told which installations an install or removal touched, once it is done.
   * Not awaited: what it does (the data addon) must not hold up or fail the install.
   */
  public constructor(
    private readonly _installer: AddonInstaller,
    private readonly _installService: AddonInstallService,
    private readonly _onAddonsChanged: (installationIds: string[]) => void = () => undefined,
  ) {}

  public register(): void {
    ipcHandle(IPC_ADDON_INSTALL, async (evt, request: InstallAddonRequest) => {
      const result = await this._installer.installAddon(request, (phase) => {
        // The window can close mid-install; the install still finishes, there's just no one to tell
        if (evt.sender.isDestroyed()) {
          return;
        }
        const progress: AddonInstallProgress = { addonId: request.addon.id, phase };
        evt.sender.send(IPC_ADDON_INSTALL_PROGRESS, progress);
      });
      this.notifyChanged([request.addon.installationId]);
      return result;
    });
    ipcHandle(IPC_ADDON_REMOVE, async (_evt, request: RemoveAddonRequest) => {
      const result = await this._installService.removeAddon(request);
      this.notifyChanged(result.removedAddons.map((addon) => addon.installationId));
      return result;
    });
  }

  private notifyChanged(installationIds: Array<string | undefined>): void {
    const ids = installationIds.filter((id): id is string => !!id);
    if (ids.length > 0) {
      this._onAddonsChanged([...new Set(ids)]);
    }
  }
}
