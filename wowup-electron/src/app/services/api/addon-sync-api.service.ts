import { Injectable, NgZone } from "@angular/core";
import { Addon } from "wowup-lib-core";

import {
  IPC_ADDON_SCAN,
  IPC_ADDON_SCAN_EVENT,
  IPC_ADDON_SCAN_PREPARE,
  IPC_ADDON_SYNC_ALL,
  IPC_ADDON_SYNC_EVENT,
  IPC_ADDON_SYNC_STATUS,
} from "../../../common/constants";
import {
  AddonScanEvent,
  AddonSyncEvent,
  PrepareAddonScanRequest,
  PreparedAddonScan,
  ScanAddonsRequest,
} from "../../../common/models/addon-scan";

import { ElectronService } from "../electron/electron.service";

@Injectable({
  providedIn: "root",
})
export class AddonSyncApiService {
  public constructor(
    private readonly _electronService: ElectronService,
    private readonly _ngZone: NgZone,
  ) {}

  /** List and fingerprint an installation's addon folders, without matching them to a provider */
  public prepareScan(request: PrepareAddonScanRequest): Promise<PreparedAddonScan> {
    return this._electronService.invoke(IPC_ADDON_SCAN_PREPARE, request);
  }

  /** Read the installation's addons off disk and match them, saving them when `request.save` is set */
  public scan(request: ScanAddonsRequest): Promise<Addon[]> {
    return this._electronService.invoke(IPC_ADDON_SCAN, request);
  }

  /** Each scan's progress and provider failures, for every installation; returns the unsubscribe */
  public onScanEvent(listener: (event: AddonScanEvent) => void): () => void {
    return this._electronService.on(IPC_ADDON_SCAN_EVENT, listener);
  }

  /** Check every installation's addons for updates and save what's found; shares a sync already running */
  public syncAll(): Promise<void> {
    return this._electronService.invoke(IPC_ADDON_SYNC_ALL);
  }

  /** Whether a sync is running, for a page that wasn't there when it started */
  public isSyncing(): Promise<boolean> {
    return this._electronService.invoke(IPC_ADDON_SYNC_STATUS);
  }

  /** Each sync's start, failures and end; returns the unsubscribe */
  public onSyncEvent(listener: (event: AddonSyncEvent) => void): () => void {
    // Ipc events arrive outside the zone, where the page would only show them at its next change detection
    return this._electronService.on(IPC_ADDON_SYNC_EVENT, (event: AddonSyncEvent) =>
      this._ngZone.run(() => listener(event)),
    );
  }
}
