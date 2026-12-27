import { Injectable } from "@angular/core";

import {
  IPC_WARCRAFT_GET_ADDON_TOCS,
  IPC_WARCRAFT_GET_CLIENT_TYPE_FOR_BINARY,
  IPC_WARCRAFT_GET_EXECUTABLE_EXTENSION,
  IPC_WARCRAFT_GET_EXECUTABLE_NAME,
  IPC_WARCRAFT_IS_WOW_APPLICATION,
  IPC_WARCRAFT_LIST_ADDONS,
  IPC_WARCRAFT_SHOW_ADDON_FOLDER,
} from "../../../common/constants";
import { AddonFolder, Toc, WowClientType } from "wowup-lib-core";

import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class WarcraftApiService {
  public constructor(private readonly _electronService: ElectronService) {}

  public getExecutableName(clientType: WowClientType): Promise<string> {
    return this._electronService.invoke(IPC_WARCRAFT_GET_EXECUTABLE_NAME, clientType);
  }

  public getClientTypeForBinary(binaryPath: string): Promise<WowClientType> {
    return this._electronService.invoke(IPC_WARCRAFT_GET_CLIENT_TYPE_FOR_BINARY, binaryPath);
  }

  public isWowApplication(appPath: string): Promise<boolean> {
    return this._electronService.invoke(IPC_WARCRAFT_IS_WOW_APPLICATION, appPath);
  }

  public getExecutableExtension(): Promise<string> {
    return this._electronService.invoke(IPC_WARCRAFT_GET_EXECUTABLE_EXTENSION);
  }

  public listAddons(installationId: string): Promise<AddonFolder[]> {
    return this._electronService.invoke(IPC_WARCRAFT_LIST_ADDONS, installationId);
  }

  /** The toc each of these addon folders loads on this installation's client */
  public getAddonTocs(installationId: string, folderNames: string[]): Promise<Toc[]> {
    return this._electronService.invoke(IPC_WARCRAFT_GET_ADDON_TOCS, installationId, folderNames);
  }

  public showAddonFolder(installationId: string, folderName: string): Promise<void> {
    return this._electronService.invoke(IPC_WARCRAFT_SHOW_ADDON_FOLDER, installationId, folderName);
  }
}
