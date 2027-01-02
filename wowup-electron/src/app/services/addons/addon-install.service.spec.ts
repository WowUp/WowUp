/* eslint-disable @typescript-eslint/unbound-method */
import { Addon, WowClientType } from "wowup-lib-core";

import { USER_ACTION_ADDON_INSTALL } from "../../../common/constants";
import { AddonInstallEvent, InstalledAddonFile, QueueInstallRequest } from "../../../common/models/addon-install";
import { AddonInstallState } from "../../models/wowup/addon-install-state";
import { AddonUpdateEvent } from "../../models/wowup/addon-update-event";
import { AnalyticsService } from "../analytics/analytics.service";
import { AddonInstallApiService } from "../api/addon-install-api.service";
import { AddonInstallService, DependencyInstallEvent, DependencyInstallState } from "./addon-install.service";

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("AddonInstallService", () => {
  let analyticsService: jasmine.SpyObj<AnalyticsService>;
  let installApi: jasmine.SpyObj<AddonInstallApiService>;
  /** Sends an event from main */
  let send: (event: AddonInstallEvent) => void;
  /** Settles the install calls made to main, in order */
  let replies: Array<{ resolve: (installed: InstalledAddonFile) => void; reject: (e: Error) => void }>;
  let events: AddonUpdateEvent[];
  let dependencyEvents: DependencyInstallEvent[];
  let service: AddonInstallService;

  function createAddon(overrides: Partial<Addon> = {}): Addon {
    return {
      id: "addon-1",
      name: "Baganator",
      providerName: "Curse",
      externalId: "1001",
      latestVersion: "1.2.0",
      installedVersion: "1.1.0",
      clientType: WowClientType.Retail,
      ...overrides,
    } as Addon;
  }

  const request = (addon: Addon): QueueInstallRequest => ({ addon, installType: "install" });
  /** Main's copy of an addon, never the page's own object */
  const installedCopy = (addon: Addon): Addon => ({ ...addon, installedVersion: addon.latestVersion });
  const completeEvent = (addon: Addon, removedAddons: Addon[] = []): AddonInstallEvent => ({
    type: "complete",
    addon: installedCopy(addon),
    installType: "install",
    removedAddons,
  });
  const dependenciesEvent = (addon: Addon, state: "resolving" | "installing" | "complete"): AddonInstallEvent => ({
    type: "dependencies",
    addon: { ...addon },
    state,
    total: 1,
    completed: 0,
  });

  function createService() {
    service = new AddonInstallService(analyticsService, installApi);
    events = [];
    dependencyEvents = [];
    service.addonInstalled$.subscribe((e) => events.push(e));
    service.dependencyInstall$.subscribe((e) => dependencyEvents.push(e));
  }

  beforeEach(() => {
    analyticsService = jasmine.createSpyObj<AnalyticsService>("AnalyticsService", ["trackAction"]);
    installApi = jasmine.createSpyObj<AddonInstallApiService>("AddonInstallApiService", [
      "install",
      "onInstallEvent",
      "getInstallStatus",
    ]);
    replies = [];
    installApi.install.and.callFake(
      () => new Promise<InstalledAddonFile>((resolve, reject) => replies.push({ resolve, reject })),
    );
    installApi.onInstallEvent.and.callFake((listener) => {
      send = listener;
      return () => undefined;
    });
    installApi.getInstallStatus.and.resolveTo([]);
    createService();
  });

  describe("an install this page asked for", () => {
    it("should show as pending before main has answered", () => {
      const addon = createAddon();
      const onUpdate = jasmine.createSpy("onUpdate");

      void service.install(request(addon), onUpdate);

      expect(installApi.install).toHaveBeenCalledOnceWith(request(addon));
      expect(onUpdate).toHaveBeenCalledOnceWith(AddonInstallState.Pending, 0);
      expect(events.map((e) => e.installState)).toEqual([AddonInstallState.Pending]);
      expect(service.isInstalling("addon-1")).toBeTrue();
    });

    it("should report main's phases to the caller and the grids, a retry only to the grids", async () => {
      const addon = createAddon();
      const onUpdate = jasmine.createSpy("onUpdate");
      const done = service.install(request(addon), onUpdate);

      send({ type: "pending", addon: { ...addon }, installType: "install" });
      for (const phase of ["downloading", "retry", "backingUp", "installing"] as const) {
        send({ type: "phase", addon: { ...addon }, installType: "install", phase });
      }
      send(completeEvent(addon));
      replies[0].resolve({ addon: installedCopy(addon), removedAddons: [] });
      await done;

      expect(onUpdate.calls.allArgs()).toEqual([
        [AddonInstallState.Pending, 0],
        [AddonInstallState.Downloading, 25],
        [AddonInstallState.BackingUp, 50],
        [AddonInstallState.Installing, 75],
        [AddonInstallState.Complete, 100],
      ]);
      expect(events.map((e) => e.installState)).toEqual([
        AddonInstallState.Pending,
        AddonInstallState.Pending,
        AddonInstallState.Downloading,
        AddonInstallState.Retry,
        AddonInstallState.BackingUp,
        AddonInstallState.Installing,
        AddonInstallState.Complete,
      ]);
      expect(events.every((e) => e.addon === addon)).toBeTrue();
    });

    it("should put the saved addon on the caller's object as soon as it is installed", async () => {
      const addon = createAddon();
      let resolved = false;
      const done = service.install(request(addon)).then(() => (resolved = true));

      send(completeEvent(addon));
      await settle();
      expect(addon.installedVersion).toEqual("1.2.0");
      expect(resolved).toBeFalse();

      // Changed while its dependencies were installing, main's reply is older than that
      addon.autoUpdateEnabled = true;
      replies[0].resolve({ addon: { ...installedCopy(addon), autoUpdateEnabled: false }, removedAddons: [] });
      await done;
      expect(addon.autoUpdateEnabled).toBeTrue();
    });

    it("should finish from the reply when it joined an install that had already reported complete", async () => {
      const addon = createAddon();
      const done = service.install(request(addon));

      replies[0].resolve({ addon: installedCopy(addon), removedAddons: [] });
      await done;

      expect(addon.installedVersion).toEqual("1.2.0");
      expect(events[events.length - 1].installState).toEqual(AddonInstallState.Complete);
      expect(service.isInstalling()).toBeFalse();
    });

    it("should report a failure once, leave the addon alone and reject", async () => {
      const addon = createAddon();
      const onUpdate = jasmine.createSpy("onUpdate");
      const errors: Error[] = [];
      service.installError$.subscribe((e) => errors.push(e));
      const done = service.install(request(addon), onUpdate);

      send({ type: "error", addon: { ...addon }, installType: "install", message: "net::ERR_FAILED" });
      replies[0].reject(new Error("net::ERR_FAILED"));

      await expectAsync(done).toBeRejectedWithError("net::ERR_FAILED");
      const failures = events.filter((e) => e.installState === AddonInstallState.Error);
      expect(failures.map((e) => e.error?.message)).toEqual(["net::ERR_FAILED"]);
      expect(onUpdate.calls.mostRecent().args).toEqual([AddonInstallState.Error, 100]);
      expect(errors.length).toEqual(1);
      expect(addon.installedVersion).toEqual("1.1.0");
      expect(service.isInstalling()).toBeFalse();
    });

    it("should report a failure main never sent an event for", async () => {
      const done = service.install(request(createAddon()));

      replies[0].reject(new Error("no handler"));

      await expectAsync(done).toBeRejected();
      expect(events[events.length - 1].installState).toEqual(AddonInstallState.Error);
      expect(service.isInstalling()).toBeFalse();
    });

    it("should survive a caller whose callback throws", () => {
      const addon = createAddon();
      void service.install(request(addon), () => {
        throw new Error("ui gone");
      });

      send(completeEvent(addon));

      expect(events[events.length - 1].installState).toEqual(AddonInstallState.Complete);
    });
  });

  describe("installs it didn't ask for", () => {
    it("should report the ones main starts by itself", () => {
      const dependency = createAddon({ id: "dep-1", externalId: "2002" });

      send({ type: "pending", addon: dependency, installType: "install" });
      expect(service.getInstallStatus("dep-1")?.installState).toEqual(AddonInstallState.Pending);

      send(completeEvent(dependency));
      expect(events.map((e) => [e.addon.id, e.installState])).toEqual([
        ["dep-1", AddonInstallState.Pending],
        ["dep-1", AddonInstallState.Complete],
      ]);
      expect(service.isInstalling()).toBeFalse();
    });

    it("should pick up the ones already running when the page loads", async () => {
      const addon = createAddon();
      installApi.getInstallStatus.and.resolveTo([
        dependenciesEvent(addon, "resolving"),
        { type: "phase", addon, installType: "update", phase: "installing" },
      ]);
      createService();
      await settle();

      expect(service.getInstallStatus("addon-1")?.installState).toEqual(AddonInstallState.Installing);
      expect(service.getDependencyInstallStatuses().length).toEqual(1);
      expect(events.length).toEqual(1);
    });

    it("should keep showing how far one is when this page asks for it again", () => {
      const addon = createAddon();
      send({ type: "phase", addon: { ...addon }, installType: "update", phase: "downloading" });

      void service.install({ addon, installType: "update" });

      expect(service.getInstallStatus("addon-1")?.installState).toEqual(AddonInstallState.Downloading);
      expect(events.map((e) => e.installState)).toEqual([AddonInstallState.Downloading]);
    });

    it("should not bring back one that finished while it was asking", async () => {
      const addon = createAddon();
      installApi.getInstallStatus.and.resolveTo([{ type: "phase", addon, installType: "update", phase: "installing" }]);
      createService();
      send(completeEvent(addon));
      await settle();

      expect(service.isInstalling()).toBeFalse();
      expect(events.map((e) => e.installState)).toEqual([AddonInstallState.Complete]);
    });
  });

  describe("dependencies", () => {
    it("should count as installing until they are done", () => {
      const installing: boolean[] = [];
      service.installing$.subscribe((value) => installing.push(value));
      const addon = createAddon();

      send(dependenciesEvent(addon, "resolving"));
      send({ type: "pending", addon, installType: "install" });
      send(completeEvent(addon));
      expect(service.isInstalling()).toBeTrue();
      expect(service.isInstalling("addon-1")).toBeFalse();

      send(dependenciesEvent(addon, "installing"));
      expect(service.getDependencyInstallStatuses().map((e) => e.state)).toEqual([DependencyInstallState.Installing]);

      send(dependenciesEvent(addon, "complete"));
      expect(service.isInstalling()).toBeFalse();
      expect(service.getDependencyInstallStatuses()).toEqual([]);
      expect(dependencyEvents.map((e) => e.state)).toEqual([
        DependencyInstallState.Resolving,
        DependencyInstallState.Installing,
        DependencyInstallState.Complete,
      ]);
      expect(installing).toEqual([false, true, false]);
    });
  });

  describe("analytics", () => {
    it("should track each install with its type, and the unknown addons main dropped as removed", () => {
      const addon = createAddon();
      send({
        type: "complete",
        addon,
        installType: "update",
        removedAddons: [createAddon({ id: "unknown-1", providerName: "Unknown" })],
      });

      expect(analyticsService.trackAction).toHaveBeenCalledWith(
        USER_ACTION_ADDON_INSTALL,
        jasmine.objectContaining({ addonId: "1001", provider: "Curse", installType: "update" }),
      );
      expect(analyticsService.trackAction).toHaveBeenCalledWith(
        USER_ACTION_ADDON_INSTALL,
        jasmine.objectContaining({ provider: "Unknown", installType: "remove" }),
      );
    });
  });
});
