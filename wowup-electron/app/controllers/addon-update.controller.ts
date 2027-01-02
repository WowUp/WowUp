import { Addon } from "wowup-lib-core";

import {
  IPC_ADDON_AUTO_UPDATE,
  IPC_ADDON_UPDATE_COUNTS,
  IPC_ADDON_VERSION_MISMATCHES,
} from "../../src/common/constants";
import { AddonUpdateCounter } from "../services/addons/addon-update-counter";
import { AddonUpdateService } from "../services/addons/addon-update.service";
import { ipcHandle, IpcController } from "./ipc-controller";

/** Changed counts go out on IPC_ADDON_UPDATE_COUNTS_EVENT, see `AddonUpdateCounterDeps.onCounts` */
export class AddonUpdateController implements IpcController {
  public constructor(
    private readonly _updateService: AddonUpdateService,
    private readonly _counter: AddonUpdateCounter,
  ) {}

  public register(): void {
    ipcHandle(IPC_ADDON_AUTO_UPDATE, () => this._updateService.runAutoUpdates());
    ipcHandle(IPC_ADDON_VERSION_MISMATCHES, (_evt, addons: Addon[]) =>
      this._updateService.findGameVersionMismatches(addons),
    );
    ipcHandle(IPC_ADDON_UPDATE_COUNTS, () => this._counter.getCounts());
    this._counter.start();
  }

  public dispose(): void {
    this._counter.stop();
  }
}
