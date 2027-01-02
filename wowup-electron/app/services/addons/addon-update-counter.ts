import { isEqual } from "lodash";
import { Addon } from "wowup-lib-core";

import { needsUpdate } from "../../../src/common/addons/update-rules";
import { AddonUpdateCounts } from "../../../src/common/models/addon-update";

/** How long changes are collected before the addons are counted, a sync saves many times in a row */
export const UPDATE_COUNT_DELAY_MS = 100;

export interface AddonUpdateCounterDeps {
  getAddons: () => Addon[];
  /** Calls back after every write to the addon store, whoever did it; returns the unsubscribe */
  onStoreChange: (listener: () => void) => () => void;
  onCounts: (counts: AddonUpdateCounts) => void;
  log: { error(...args: unknown[]): void };
}

/** Counts the addons that have an update, and tells when that changed */
export class AddonUpdateCounter {
  private _lastSent: AddonUpdateCounts | undefined;
  private _timer: ReturnType<typeof setTimeout> | undefined;
  private _unsubscribe: (() => void) | undefined;

  public constructor(private readonly deps: AddonUpdateCounterDeps) {}

  public start(): void {
    this._unsubscribe ??= this.deps.onStoreChange(() => this.schedule());
  }

  public stop(): void {
    this._unsubscribe?.();
    this._unsubscribe = undefined;
    clearTimeout(this._timer);
    this._timer = undefined;
  }

  /** For a page that just loaded. Counts as sent, so going back to what was sent before is still reported. */
  public getCounts(): AddonUpdateCounts {
    this._lastSent = this.count();
    return this._lastSent;
  }

  private count(): AddonUpdateCounts {
    const counts: AddonUpdateCounts = { total: 0, byInstallation: {} };
    for (const addon of this.deps.getAddons()) {
      if (!needsUpdate(addon)) {
        continue;
      }
      counts.total += 1;
      if (addon.installationId) {
        counts.byInstallation[addon.installationId] = (counts.byInstallation[addon.installationId] ?? 0) + 1;
      }
    }
    return counts;
  }

  /** Not pushed back by later changes, or a long sync would keep the counts from ever going out */
  private schedule(): void {
    this._timer ??= setTimeout(() => {
      this._timer = undefined;
      this.send();
    }, UPDATE_COUNT_DELAY_MS);
  }

  private send(): void {
    try {
      const counts = this.count();
      if (!isEqual(counts, this._lastSent)) {
        this._lastSent = counts;
        this.deps.onCounts(counts);
      }
    } catch (e) {
      this.deps.log.error("[AddonUpdateCounter] failed to count updates", e);
    }
  }
}
