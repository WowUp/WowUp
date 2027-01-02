import { Injectable } from "@angular/core";

import { IPC_GET_ASSET_FILE_PATH } from "../../../common/constants";
import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class FileService {
  public constructor(private _electronService: ElectronService) {}

  /** For handing to the os, like a notification icon */
  public getAssetFilePath(fileName: string): Promise<string> {
    return this._electronService.invoke<string>(IPC_GET_ASSET_FILE_PATH, fileName);
  }
}
