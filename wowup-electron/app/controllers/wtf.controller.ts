import { shell } from "electron";

import {
  IPC_WTF_APPLY_BACKUP,
  IPC_WTF_BACKUP_PROGRESS,
  IPC_WTF_CREATE_BACKUP,
  IPC_WTF_DELETE_BACKUP,
  IPC_WTF_GET_ACCOUNTS,
  IPC_WTF_GET_BACKUPS,
  IPC_WTF_GET_CHARACTER_VARIABLES,
  IPC_WTF_GET_CHARACTERS,
  IPC_WTF_GET_CONTENTS,
  IPC_WTF_GET_GLOBAL_VARIABLES,
  IPC_WTF_GET_LOCATIONS,
  IPC_WTF_GET_SERVERS,
  IPC_WTF_SHOW_BACKUP_FOLDER,
} from "../../src/common/constants";
import { WtfBackupProgress } from "../../src/common/models/wtf";
import { WtfService } from "../services/wtf/wtf.service";
import { ipcHandle, IpcController } from "./ipc-controller";

export class WtfController implements IpcController {
  public constructor(private readonly wtfService: WtfService) {}

  public register(): void {
    ipcHandle(IPC_WTF_GET_LOCATIONS, (_evt, installationId: string) => this.wtfService.getLocations(installationId));
    ipcHandle(IPC_WTF_GET_CONTENTS, (_evt, installationId: string) => this.wtfService.getContents(installationId));
    ipcHandle(IPC_WTF_GET_ACCOUNTS, (_evt, installationId: string) => this.wtfService.getAccounts(installationId));
    ipcHandle(IPC_WTF_GET_SERVERS, (_evt, installationId: string, account: string) =>
      this.wtfService.getServers(installationId, account),
    );
    ipcHandle(IPC_WTF_GET_CHARACTERS, (_evt, installationId: string, account: string, server: string) =>
      this.wtfService.getCharacters(installationId, account, server),
    );
    ipcHandle(
      IPC_WTF_GET_CHARACTER_VARIABLES,
      (_evt, installationId: string, account: string, server: string, character: string) =>
        this.wtfService.getCharacterVariables(installationId, account, server, character),
    );
    ipcHandle(IPC_WTF_GET_GLOBAL_VARIABLES, (_evt, installationId: string, account: string) =>
      this.wtfService.getGlobalVariables(installationId, account),
    );
    ipcHandle(IPC_WTF_GET_BACKUPS, (_evt, installationId: string) => this.wtfService.getBackupList(installationId));
    ipcHandle(IPC_WTF_CREATE_BACKUP, (evt, installationId: string) =>
      this.wtfService.createBackup(installationId, (fileCount) => {
        if (evt.sender.isDestroyed()) {
          return;
        }
        const progress: WtfBackupProgress = { installationId, fileCount };
        evt.sender.send(IPC_WTF_BACKUP_PROGRESS, progress);
      }),
    );
    ipcHandle(IPC_WTF_DELETE_BACKUP, (_evt, installationId: string, fileName: string) =>
      this.wtfService.deleteBackup(installationId, fileName),
    );
    ipcHandle(IPC_WTF_APPLY_BACKUP, (_evt, installationId: string, fileName: string) =>
      this.wtfService.applyBackup(installationId, fileName),
    );
    ipcHandle(IPC_WTF_SHOW_BACKUP_FOLDER, (_evt, installationId: string) => {
      shell.showItemInFolder(this.wtfService.getBackupFolderPath(installationId));
    });
  }
}
