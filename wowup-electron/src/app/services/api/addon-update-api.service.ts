import { Injectable, NgZone } from "@angular/core";
import { Addon } from "wowup-lib-core";

import {
  IPC_ADDON_AUTO_UPDATE,
  IPC_ADDON_UPDATE_COUNTS,
  IPC_ADDON_UPDATE_COUNTS_EVENT,
  IPC_ADDON_VERSION_MISMATCHES,
} from "../../../common/constants";
import { AddonUpdateCounts, AddonVersionMismatch, AutoUpdateResult } from "../../../common/models/addon-update";
import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class AddonUpdateApiService {
  public constructor(
    private readonly _electronService: ElectronService,
    private readonly _ngZone: NgZone,
  ) {}

  /** Sync, then update the addons set to auto update; shares a run already going */
  public runAutoUpdates(): Promise<AutoUpdateResult> {
    return this._electronService.invoke(IPC_ADDON_AUTO_UPDATE);
  }

  /** The addons whose update needs a newer game version, which main re-reads first. Returns copies of the addons. */
  public findGameVersionMismatches(addons: Addon[]): Promise<AddonVersionMismatch[]> {
    return this._electronService.invoke(IPC_ADDON_VERSION_MISMATCHES, addons);
  }

  public getUpdateCounts(): Promise<AddonUpdateCounts> {
    return this._electronService.invoke(IPC_ADDON_UPDATE_COUNTS);
  }

  /** The counts each time they change; returns the unsubscribe */
  public onUpdateCounts(listener: (counts: AddonUpdateCounts) => void): () => void {
    // Ipc events arrive outside the zone, where the page would only show them at its next change detection
    return this._electronService.on(IPC_ADDON_UPDATE_COUNTS_EVENT, (counts: AddonUpdateCounts) =>
      this._ngZone.run(() => listener(counts)),
    );
  }
}
