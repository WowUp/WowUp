import {
  IPC_ADDONS_GET_ALL_FOR_INSTALLATION,
  IPC_ADDONS_GET_BY_EXTERNAL_ID,
  IPC_ADDONS_GET_BY_EXTERNAL_IDS,
  IPC_ADDONS_GET_BY_ID,
  IPC_ADDONS_UPDATE_SETTINGS,
} from "../../src/common/constants";
import { UpdateAddonSettingsRequest } from "../../src/common/models/addon-settings";
import { AddonRepository } from "../services/addons/addon-repository";
import { ipcHandle, IpcController } from "./ipc-controller";

/** The saved addons. The page can read them, but of what is saved it changes only the user's settings. */
export class AddonController implements IpcController {
  public constructor(private readonly repository: AddonRepository) {}

  public register(): void {
    ipcHandle(IPC_ADDONS_GET_BY_ID, (_evt, addonId: string) => this.repository.getById(addonId));
    ipcHandle(IPC_ADDONS_GET_ALL_FOR_INSTALLATION, (_evt, installationId: string) =>
      this.repository.getAllForInstallation(installationId),
    );
    ipcHandle(IPC_ADDONS_GET_BY_EXTERNAL_ID, (_evt, externalId: string, providerName: string, installationId: string) =>
      this.repository.getByExternalId(externalId, providerName, installationId),
    );
    ipcHandle(IPC_ADDONS_GET_BY_EXTERNAL_IDS, (_evt, externalIds: string[]) =>
      this.repository.getByExternalIds(externalIds),
    );
    ipcHandle(IPC_ADDONS_UPDATE_SETTINGS, (_evt, request: UpdateAddonSettingsRequest) =>
      this.repository.updateSettings(request.addonIds, request.settings),
    );
  }
}
