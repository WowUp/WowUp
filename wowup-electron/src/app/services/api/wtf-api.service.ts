import { Injectable } from "@angular/core";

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
} from "../../../common/constants";
import { WtfBackup, WtfBackupProgress, WtfFileStats, WtfLocations, WtfNode } from "../../../common/models/wtf";
import { ElectronService } from "../electron/electron.service";

/** An installation's WTF folder and its backups, all handled in main */
@Injectable({
  providedIn: "root",
})
export class WtfApiService {
  public constructor(private readonly _electronService: ElectronService) {}

  public getLocations(installationId: string): Promise<WtfLocations> {
    return this._electronService.invoke(IPC_WTF_GET_LOCATIONS, installationId);
  }

  public getContents(installationId: string): Promise<WtfNode> {
    return this._electronService.invoke(IPC_WTF_GET_CONTENTS, installationId);
  }

  public getAccounts(installationId: string): Promise<string[]> {
    return this._electronService.invoke(IPC_WTF_GET_ACCOUNTS, installationId);
  }

  public getServers(installationId: string, account: string): Promise<string[]> {
    return this._electronService.invoke(IPC_WTF_GET_SERVERS, installationId, account);
  }

  public getCharacters(installationId: string, account: string, server: string): Promise<string[]> {
    return this._electronService.invoke(IPC_WTF_GET_CHARACTERS, installationId, account, server);
  }

  public getCharacterVariables(
    installationId: string,
    account: string,
    server: string,
    character: string,
  ): Promise<WtfFileStats[]> {
    return this._electronService.invoke(IPC_WTF_GET_CHARACTER_VARIABLES, installationId, account, server, character);
  }

  public getGlobalVariables(installationId: string, account: string): Promise<WtfFileStats[]> {
    return this._electronService.invoke(IPC_WTF_GET_GLOBAL_VARIABLES, installationId, account);
  }

  public getBackups(installationId: string): Promise<WtfBackup[]> {
    return this._electronService.invoke(IPC_WTF_GET_BACKUPS, installationId);
  }

  /** `onFileCount` hears how many files and folders go into the backup, before zipping starts */
  public async createBackup(installationId: string, onFileCount?: (count: number) => void): Promise<void> {
    const listener = (_evt: unknown, progress: WtfBackupProgress) => {
      if (progress.installationId === installationId) {
        onFileCount?.(progress.fileCount);
      }
    };
    this._electronService.on(IPC_WTF_BACKUP_PROGRESS, listener);
    try {
      await this._electronService.invoke(IPC_WTF_CREATE_BACKUP, installationId);
    } finally {
      this._electronService.off(IPC_WTF_BACKUP_PROGRESS, listener);
    }
  }

  public deleteBackup(installationId: string, fileName: string): Promise<void> {
    return this._electronService.invoke(IPC_WTF_DELETE_BACKUP, installationId, fileName);
  }

  public applyBackup(installationId: string, fileName: string): Promise<void> {
    return this._electronService.invoke(IPC_WTF_APPLY_BACKUP, installationId, fileName);
  }

  public showBackupFolder(installationId: string): Promise<void> {
    return this._electronService.invoke(IPC_WTF_SHOW_BACKUP_FOLDER, installationId);
  }
}
