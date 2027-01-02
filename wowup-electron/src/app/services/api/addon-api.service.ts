import { Injectable } from "@angular/core";
import { Addon } from "wowup-lib-core";

import {
  IPC_ADDONS_GET_ALL_FOR_INSTALLATION,
  IPC_ADDONS_GET_BY_EXTERNAL_ID,
  IPC_ADDONS_GET_BY_EXTERNAL_IDS,
  IPC_ADDONS_GET_BY_ID,
  IPC_ADDONS_UPDATE_SETTINGS,
} from "../../../common/constants";
import { AddonSettings, UpdateAddonSettingsRequest } from "../../../common/models/addon-settings";
import { ElectronService } from "../electron/electron.service";

/** The saved addons, which main owns: the page reads them and can change only their settings */
@Injectable({
  providedIn: "root",
})
export class AddonApiService {
  public constructor(private readonly _electronService: ElectronService) {}

  public getById(addonId: string): Promise<Addon | undefined> {
    return this._electronService.invoke(IPC_ADDONS_GET_BY_ID, addonId);
  }

  public getAllForInstallation(installationId: string): Promise<Addon[]> {
    return this._electronService.invoke(IPC_ADDONS_GET_ALL_FOR_INSTALLATION, installationId);
  }

  public getByExternalId(externalId: string, providerName: string, installationId: string): Promise<Addon | undefined> {
    return this._electronService.invoke(IPC_ADDONS_GET_BY_EXTERNAL_ID, externalId, providerName, installationId);
  }

  public getByExternalIds(externalIds: string[]): Promise<Addon[]> {
    return this._electronService.invoke(IPC_ADDONS_GET_BY_EXTERNAL_IDS, externalIds);
  }

  /** Returns the addons as saved, without any that are no longer saved */
  public updateSettings(addonIds: string[], settings: Partial<AddonSettings>): Promise<Addon[]> {
    const request: UpdateAddonSettingsRequest = { addonIds, settings };
    return this._electronService.invoke(IPC_ADDONS_UPDATE_SETTINGS, request);
  }
}
