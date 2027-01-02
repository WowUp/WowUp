import { Addon } from "wowup-lib-core";

import { getRequiredDependencies } from "../../../src/common/addons/create-addon";
import {
  AddonDependencyInstallEvent,
  AddonInstallEvent,
  InstalledAddonFile,
  QueueInstallRequest,
} from "../../../src/common/models/addon-install";
import { AddonDependencies } from "./addon-dependencies";
import { AddonInstaller } from "./addon-installer";

/** Installs running at the same time; the rest wait for a slot */
export const MAX_CONCURRENT_INSTALLS = 3;

/** What the queue works with. Built per window, unlike the queue, see `AddonInstallQueue.connect`. */
export interface AddonInstallQueueHost {
  installer: Pick<AddonInstaller, "installAddon">;
  dependencies: Pick<AddonDependencies, "resolveMissing">;
  saveAddon: (addon: Addon) => void;
  /** Told about every install, whoever asked for it. There may be no page listening. */
  onEvent: (event: AddonInstallEvent) => void;
  /** Called after each addon installed, dependencies included */
  onInstalled: (installationId: string | undefined) => void;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

interface InstallJob {
  request: QueueInstallRequest;
  /** The last event of the addon's own install, undefined once that is over */
  installEvent?: AddonInstallEvent;
  /** The last event of its dependencies, undefined when there are none or they are done */
  dependencyEvent?: AddonDependencyInstallEvent;
  done?: Promise<InstalledAddonFile>;
}

/**
 * Every install goes through here: a few at a time, each addon followed by the required dependencies
 * it is missing. There is one for the whole app, so what is queued survives a page reload and, on
 * macOS, the window being closed and opened again.
 */
export class AddonInstallQueue {
  private readonly _jobs = new Map<string, InstallJob>();
  /** The dependencies being looked up or installed right now, so two parents never pull in the same one */
  private readonly _pendingDependencies = new Set<string>();
  private readonly _waiting: Array<() => void> = [];
  private _running = 0;

  public constructor(private _host: AddonInstallQueueHost) {}

  /** Carry on with a new window's services. Whatever an install has already started it finishes with the old ones. */
  public connect(host: AddonInstallQueueHost): void {
    this._host = host;
  }

  /**
   * Install the addon, then its missing dependencies. Resolves when all of that is done; a dependency
   * that fails is logged and never fails its parent. Asking again for the version of an addon that is
   * already queued shares that install, a reloaded page doesn't know about it.
   */
  public install(request: QueueInstallRequest): Promise<InstalledAddonFile> {
    const { addon } = request;
    const key = [addon.id, addon.externalLatestReleaseId, addon.latestVersion].join("|");
    const queued = this._jobs.get(key);
    if (queued?.done !== undefined) {
      return queued.done;
    }

    const job: InstallJob = { request };
    this._jobs.set(key, job);
    job.done = this.run(job).finally(() => this._jobs.delete(key));
    return job.done;
  }

  /** The last event of everything queued or running, for a page that missed them */
  public getStatus(): AddonInstallEvent[] {
    return [...this._jobs.values()]
      .flatMap((job): Array<AddonInstallEvent | undefined> => [job.dependencyEvent, job.installEvent])
      .filter((event): event is AddonInstallEvent => event !== undefined);
  }

  private async run(job: InstallJob): Promise<InstalledAddonFile> {
    const { addon, saveFirst } = job.request;
    if (saveFirst) {
      this._host.saveAddon(addon);
    }

    // Reported from the start, so nothing reads as done between the addon's own install completing
    // and its dependencies being looked up
    this.reportDependencies(job, addon, "resolving", getRequiredDependencies(addon).length);

    const installed = await this.installAddon(job);
    await this.installDependencies(job, installed.addon);
    return installed;
  }

  /** The addon's own install. It gives its slot up at the end, so dependencies never wait on their parent's. */
  private async installAddon(job: InstallJob): Promise<InstalledAddonFile> {
    const { addon, originalAddon, installType } = job.request;
    this.report(job, { type: "pending", addon, installType });

    await this.takeSlot();
    try {
      this.log(installType, addon, `'${addon.installedVersion ?? ""}' -> '${addon.latestVersion ?? ""}'`);
      const installed = await this._host.installer.installAddon({ addon, originalAddon }, (phase) =>
        this.report(job, { type: "phase", addon, installType, phase }),
      );
      this.log(`${installType} complete`, installed.addon, installed.addon.installedVersion ?? "");

      // A retried download can have synced the addon to a release with other dependencies
      this.reportDependencies(job, installed.addon, "resolving", getRequiredDependencies(installed.addon).length);
      this.report(job, { type: "complete", installType, ...installed });
      this.notifyInstalled(addon.installationId);
      return installed;
    } catch (e) {
      this._host.log.error(`[AddonInstallQueue] ${installType} failed: ${addon.name}`, e);
      this.report(job, {
        type: "error",
        addon,
        installType,
        message: e instanceof Error ? e.message : String(e),
      });
      this.reportDependencies(job, addon, "complete");
      throw e;
    } finally {
      this.releaseSlot();
    }
  }

  /** All of them are looked up first and then queued together, so every one shows as pending at once */
  private async installDependencies(job: InstallJob, parent: Addon): Promise<void> {
    if (getRequiredDependencies(parent).length === 0) {
      return;
    }

    let completed = 0;
    let total = 0;
    try {
      const resolved = await this._host.dependencies.resolveMissing(parent, this._pendingDependencies);
      total = resolved.length;
      if (total === 0) {
        return;
      }

      this.reportDependencies(job, parent, "installing", total);
      await Promise.all(
        resolved.map(async ({ addon, pendingKey }) => {
          try {
            this._host.log.info(`[InstallDependency] ${parent.name} requires ${addon.name}`);
            await this.install({ addon, installType: "install", saveFirst: true });
          } catch (e) {
            this._host.log.error(`[InstallDependencies] ${parent.name}: failed to install ${addon.name}`, e);
          } finally {
            this._pendingDependencies.delete(pendingKey);
            completed += 1;
            this.reportDependencies(job, parent, "installing", total, completed);
          }
        }),
      );
    } catch (e) {
      // The parent is installed, whatever went wrong here
      this._host.log.error(`[InstallDependencies] ${parent.name}: failed`, e);
    } finally {
      this.reportDependencies(job, parent, "complete", total, completed);
    }
  }

  private report(job: InstallJob, event: AddonInstallEvent): void {
    job.installEvent = event.type === "complete" || event.type === "error" ? undefined : event;
    this.send(event);
  }

  /** Says nothing about an addon without dependencies, unless it was reported as having some */
  private reportDependencies(
    job: InstallJob,
    addon: Addon,
    state: AddonDependencyInstallEvent["state"],
    total = 0,
    completed = 0,
  ): void {
    const isOver = state === "complete" || total === 0;
    if (isOver && !job.dependencyEvent) {
      return;
    }

    const event: AddonDependencyInstallEvent = {
      type: "dependencies",
      addon,
      state: isOver ? "complete" : state,
      total,
      completed,
    };
    job.dependencyEvent = isOver ? undefined : event;
    this.send(event);
  }

  /** An install must not fail because there was trouble telling someone about it */
  private send(event: AddonInstallEvent): void {
    try {
      this._host.onEvent(event);
    } catch (e) {
      this._host.log.error("[AddonInstallQueue] failed to send an event", e);
    }
  }

  private notifyInstalled(installationId: string | undefined): void {
    try {
      this._host.onInstalled(installationId);
    } catch (e) {
      this._host.log.error("[AddonInstallQueue] onInstalled failed", e);
    }
  }

  private async takeSlot(): Promise<void> {
    if (this._running < MAX_CONCURRENT_INSTALLS) {
      this._running += 1;
      return;
    }
    // releaseSlot hands its slot straight over, so the count stays as it is
    await new Promise<void>((resolve) => this._waiting.push(resolve));
  }

  private releaseSlot(): void {
    const next = this._waiting.shift();
    if (next) {
      next();
    } else {
      this._running -= 1;
    }
  }

  private log(action: string, addon: Addon, detail: string): void {
    this._host.log.info(
      `[AddonInstallQueue] ${action}: ${addon.providerName ?? ""} ${addon.externalId ?? "NO_EXT_ID"} ${addon.name} ${detail}`,
    );
  }
}
