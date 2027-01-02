import { shell } from "electron";
import * as path from "path";
import { WowClientType } from "wowup-lib-core";

import {
  IPC_WARCRAFT_GET_ADDON_TOCS,
  IPC_WARCRAFT_GET_CLIENT_TYPE_FOR_BINARY,
  IPC_WARCRAFT_GET_EXECUTABLE_EXTENSION,
  IPC_WARCRAFT_GET_EXECUTABLE_NAME,
  IPC_WARCRAFT_IS_WOW_APPLICATION,
  IPC_WARCRAFT_LIST_ADDONS,
  IPC_WARCRAFT_SHOW_ADDON_FOLDER,
} from "../../../src/common/constants";
import { InstalledAddonsService } from "../../services/warcraft/installed-addons.service";
import { WarcraftPlatform } from "../../services/warcraft/warcraft-platform.service";
import { ipcHandle, IpcController } from "../ipc-controller";

export class WarcraftController implements IpcController {
  public constructor(
    private readonly platform: WarcraftPlatform,
    private readonly installedAddons: InstalledAddonsService,
    private readonly pathExists: (filePath: string) => Promise<boolean>,
  ) {}

  public register(): void {
    ipcHandle(IPC_WARCRAFT_GET_EXECUTABLE_NAME, (_evt, clientType: WowClientType) =>
      this.platform.getExecutableName(clientType),
    );
    ipcHandle(IPC_WARCRAFT_GET_CLIENT_TYPE_FOR_BINARY, (_evt, binaryPath: string) =>
      this.platform.getClientType(binaryPath),
    );
    ipcHandle(
      IPC_WARCRAFT_IS_WOW_APPLICATION,
      async (_evt, appPath: string) =>
        (await this.pathExists(appPath)) && this.platform.isWowApplication(path.basename(appPath)),
    );
    ipcHandle(IPC_WARCRAFT_GET_EXECUTABLE_EXTENSION, () => this.platform.getExecutableExtension());
    ipcHandle(IPC_WARCRAFT_LIST_ADDONS, (_evt, installationId: string) =>
      this.installedAddons.listAddons(installationId),
    );
    ipcHandle(IPC_WARCRAFT_GET_ADDON_TOCS, (_evt, installationId: string, folderNames: string[]) =>
      this.installedAddons.getTocs(installationId, folderNames),
    );
    ipcHandle(IPC_WARCRAFT_SHOW_ADDON_FOLDER, async (_evt, installationId: string, folderName: string) => {
      const error = await shell.openPath(this.installedAddons.getFolderPath(installationId, folderName));
      if (error) {
        throw new Error(error);
      }
    });
  }
}
