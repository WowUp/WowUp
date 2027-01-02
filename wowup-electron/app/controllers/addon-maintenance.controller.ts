import { IPC_ADDON_MAINTENANCE, IPC_ADDON_MIGRATION_NEEDED } from "../../src/common/constants";
import { AddonMaintenanceService } from "../services/addons/addon-maintenance.service";
import { ipcHandle, IpcController } from "./ipc-controller";

/** Addons the upkeep drops are reported on IPC_ADDONS_REMOVED_EVENT, see `AddonMaintenanceDeps.onRemoved` */
export class AddonMaintenanceController implements IpcController {
  /** @param runStartup once per app start: every later call gets the first one's promise */
  public constructor(
    private readonly _maintenanceService: AddonMaintenanceService,
    private readonly _runStartup: () => Promise<void>,
  ) {}

  public register(): void {
    ipcHandle(IPC_ADDON_MIGRATION_NEEDED, () => this._maintenanceService.needsMigration());
    ipcHandle(IPC_ADDON_MAINTENANCE, () => this._runStartup());
  }
}
