import { Injectable } from "@angular/core";
import { BehaviorSubject, distinctUntilChanged, Subject } from "rxjs";
import { Addon, getEnumName, WowClientType } from "wowup-lib-core";

import { USER_ACTION_ADDON_INSTALL } from "../../../common/constants";
import {
  AddonDependencyInstallEvent,
  AddonInstallEvent,
  AddonInstallPhase,
  DependencyInstallPhase,
  QueueInstallRequest,
} from "../../../common/models/addon-install";
import { AddonInstallState } from "../../models/wowup/addon-install-state";
import { AddonUpdateEvent } from "../../models/wowup/addon-update-event";
import { AnalyticsService } from "../analytics/analytics.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";

export type InstallType = "install" | "update" | "remove";

export type InstallProgressCallback = (installState: AddonInstallState, progress: number) => void;

export enum DependencyInstallState {
  Resolving,
  Installing,
  Complete,
}

/** Progress of the required dependencies an addon install pulled in, the addon is the parent */
export interface DependencyInstallEvent {
  addon: Addon;
  state: DependencyInstallState;
  total: number;
  completed: number;
}

/** Someone on this page waiting for an install */
interface InstallCaller {
  addon: Addon;
  onUpdate: InstallProgressCallback;
  /** The addon's own install is over, though its dependencies may not be */
  settled: boolean;
}

const PHASE_STATES: Record<AddonInstallPhase, { installState: AddonInstallState; progress: number }> = {
  downloading: { installState: AddonInstallState.Downloading, progress: 25 },
  retry: { installState: AddonInstallState.Retry, progress: 0 },
  backingUp: { installState: AddonInstallState.BackingUp, progress: 50 },
  installing: { installState: AddonInstallState.Installing, progress: 75 },
};

const DEPENDENCY_STATES: Record<DependencyInstallPhase, DependencyInstallState> = {
  resolving: DependencyInstallState.Resolving,
  installing: DependencyInstallState.Installing,
  complete: DependencyInstallState.Complete,
};

/**
 * Main queues and runs the installs (`AddonInstallQueue`). This asks for them and turns main's events
 * into what the pages listen to, whoever started the install: this page, one before a reload, or main
 * itself for a dependency.
 */
@Injectable({
  providedIn: "root",
})
export class AddonInstallService {
  private readonly _installErrorSrc = new Subject<Error>();
  private readonly _addonInstalledSrc = new Subject<AddonUpdateEvent>();
  private readonly _dependencyInstallSrc = new Subject<DependencyInstallEvent>();
  private readonly _installingSrc = new BehaviorSubject<boolean>(false);

  /** By addon id */
  private readonly _callers = new Map<string, InstallCaller[]>();
  /** The last event of each addon being installed, by addon id */
  private readonly _activeInstalls = new Map<string, AddonUpdateEvent>();
  /** Dependency progress of each parent addon whose dependencies are not all installed yet, by addon id */
  private readonly _activeDependencyInstalls = new Map<string, DependencyInstallEvent>();

  public readonly addonInstalled$ = this._addonInstalledSrc.asObservable();
  public readonly installError$ = this._installErrorSrc.asObservable();
  public readonly dependencyInstall$ = this._dependencyInstallSrc.asObservable();
  /** True while any install, or the dependencies one pulled in, is still running */
  public readonly installing$ = this._installingSrc.pipe(distinctUntilChanged());

  public constructor(
    private _analyticsService: AnalyticsService,
    private _addonInstallApiService: AddonInstallApiService,
  ) {
    // Ids heard about since the page loaded, whose events are newer than what the query below returns
    const heardOf = new Set<string>();
    let loaded = false;
    this._addonInstallApiService.onInstallEvent((event) => {
      if (!loaded) {
        heardOf.add(event.addon.id);
      }
      this.onInstallEvent(event);
    });

    // Installs carry on in main through a reload, pick up the ones already going
    this._addonInstallApiService
      .getInstallStatus()
      .then((events) => events.filter((event) => !heardOf.has(event.addon.id)).forEach(this.onInstallEvent))
      .catch((e) => console.error("Failed to get the running installs", e))
      .finally(() => {
        loaded = true;
        heardOf.clear();
      });
  }

  /**
   * Install an addon and the dependencies it is missing; resolves when all of them are done.
   * What main saved is copied onto the addon passed in, since callers and the grids hold that object.
   */
  public async install(request: QueueInstallRequest, onUpdate: InstallProgressCallback = () => {}): Promise<void> {
    const { addon } = request;
    const caller: InstallCaller = { addon, onUpdate, settled: false };
    this._callers.set(addon.id, [...(this._callers.get(addon.id) ?? []), caller]);

    // Without waiting for main to say so, the row must not be clickable until then
    this.notifyCallers([caller], AddonInstallState.Pending, 0);
    // One already running is joined: main won't repeat how far it is, so don't put the row back to pending
    if (!this._activeInstalls.has(addon.id)) {
      this.reportInstall({ addon, installState: AddonInstallState.Pending, progress: 0 });
    }

    try {
      const installed = await this._addonInstallApiService.install(request);
      // Only when it joined an install whose own part was already over, main's event says so otherwise
      if (!caller.settled) {
        this.settle(addon.id, AddonInstallState.Complete, installed.addon);
      }
    } catch (e) {
      console.error(e);
      if (!caller.settled) {
        this.settle(addon.id, AddonInstallState.Error, addon, e instanceof Error ? e : undefined);
      }
      throw e;
    } finally {
      this.removeCaller(addon.id, caller);
    }
  }

  public isInstalling(addonId?: string): boolean {
    if (!addonId) {
      return this._activeInstalls.size > 0 || this._activeDependencyInstalls.size > 0;
    }
    return this._activeInstalls.has(addonId);
  }

  public getInstallStatus(addonId: string): AddonUpdateEvent | undefined {
    return this._activeInstalls.get(addonId);
  }

  /** Progress of every addon whose dependencies are still being installed */
  public getDependencyInstallStatuses(): DependencyInstallEvent[] {
    return [...this._activeDependencyInstalls.values()];
  }

  private onInstallEvent = (event: AddonInstallEvent): void => {
    const callers = this.getWaitingCallers(event.addon.id);
    const addon = this.getHeldAddon(event.addon);

    switch (event.type) {
      case "pending":
        // The callers were told when they asked
        this.reportInstall({ addon, installState: AddonInstallState.Pending, progress: 0 });
        break;
      case "phase": {
        const { installState, progress } = PHASE_STATES[event.phase];
        // A retry only shows on the grids; the caller's callback never hears about one
        if (installState !== AddonInstallState.Retry) {
          this.notifyCallers(callers, installState, progress);
        }
        this.reportInstall({ addon, installState, progress });
        break;
      }
      case "complete":
        this.trackInstallAction(event.installType, event.addon);
        event.removedAddons.forEach((removed) => this.trackInstallAction("remove", removed));
        this.settle(event.addon.id, AddonInstallState.Complete, event.addon);
        break;
      case "error":
        this.settle(event.addon.id, AddonInstallState.Error, event.addon, new Error(event.message));
        break;
      case "dependencies":
        this.reportDependencies({ ...event, addon });
        break;
    }
  };

  /** The addon's own install is over: tell the callers waiting for it, then the pages */
  private settle(
    addonId: string,
    installState: AddonInstallState.Complete | AddonInstallState.Error,
    result: Addon,
    error?: Error,
  ): void {
    const addon = this.getHeldAddon(result);
    const callers = this.getWaitingCallers(addonId);
    for (const caller of callers) {
      caller.settled = true;
      if (installState === AddonInstallState.Complete) {
        Object.assign(caller.addon, result);
      }
    }

    this.notifyCallers(callers, installState, 100);
    this.reportInstall({ addon, installState, progress: 100, error });
    if (error) {
      this._installErrorSrc.next(error);
    }
  }

  private reportInstall(event: AddonUpdateEvent): void {
    if ([AddonInstallState.Complete, AddonInstallState.Error].includes(event.installState)) {
      this._activeInstalls.delete(event.addon.id);
    } else {
      this._activeInstalls.set(event.addon.id, event);
    }
    this._installingSrc.next(this.isInstalling());
    this._addonInstalledSrc.next(event);
  }

  /** A complete one is dropped before anyone hears about it */
  private reportDependencies({ addon, state, total, completed }: AddonDependencyInstallEvent): void {
    const event: DependencyInstallEvent = { addon, state: DEPENDENCY_STATES[state], total, completed };
    if (event.state === DependencyInstallState.Complete) {
      this._activeDependencyInstalls.delete(addon.id);
    } else {
      this._activeDependencyInstalls.set(addon.id, event);
    }
    this._installingSrc.next(this.isInstalling());
    this._dependencyInstallSrc.next(event);
  }

  /** A caller whose dialog is gone must not keep the others from hearing */
  private notifyCallers(callers: InstallCaller[], installState: AddonInstallState, progress: number): void {
    for (const caller of callers) {
      try {
        caller.onUpdate(installState, progress);
      } catch (e) {
        console.error("Install progress callback failed", e);
      }
    }
  }

  private getWaitingCallers(addonId: string): InstallCaller[] {
    return (this._callers.get(addonId) ?? []).filter((caller) => !caller.settled);
  }

  /** The object a caller on this page passed in for this addon, if there is one */
  private getHeldAddon(addon: Addon): Addon {
    return this._callers.get(addon.id)?.[0]?.addon ?? addon;
  }

  private removeCaller(addonId: string, caller: InstallCaller): void {
    const remaining = (this._callers.get(addonId) ?? []).filter((c) => c !== caller);
    if (remaining.length > 0) {
      this._callers.set(addonId, remaining);
    } else {
      this._callers.delete(addonId);
    }
  }

  private trackInstallAction(installType: InstallType, addon: Addon) {
    this._analyticsService.trackAction(USER_ACTION_ADDON_INSTALL, {
      clientType: getEnumName(WowClientType, addon.clientType),
      provider: addon.providerName,
      addon: addon.name,
      addonId: addon.externalId,
      installType,
    });
  }
}
