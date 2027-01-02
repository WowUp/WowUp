import { Injectable } from "@angular/core";

import { IPC_ADDON_MAINTENANCE, IPC_ADDON_MIGRATION_NEEDED } from "../../../common/constants";
import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class AddonMaintenanceApiService {
  public constructor(private readonly _electronService: ElectronService) {}

  /** Whether the saved addons still have to be brought up to date with this app version, which can take a while */
  public needsMigration(): Promise<boolean> {
    return this._electronService.invoke(IPC_ADDON_MIGRATION_NEEDED);
  }

  /** Main's upkeep of the saved addons. It runs once per app start, later calls wait for that run. */
  public runStartup(): Promise<void> {
    return this._electronService.invoke(IPC_ADDON_MAINTENANCE);
  }
}
