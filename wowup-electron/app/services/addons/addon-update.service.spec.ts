import { expect } from "chai";
import { Addon, WowClientType, WowInstallation } from "wowup-lib-core";

import { InstalledAddonFile, QueueInstallRequest } from "../../../src/common/models/addon-install";
import { AddonUpdateService } from "./addon-update.service";

describe("AddonUpdateService", () => {
  let installation: WowInstallation;
  /** The addons with auto update on */
  let addons: Addon[];
  /** What the service did, in order */
  let calls: string[];
  let requests: QueueInstallRequest[];
  let errors: unknown[][];
  let sync: () => Promise<void>;
  let refresh: () => Promise<unknown>;
  let install: (request: QueueInstallRequest) => Promise<InstalledAddonFile>;
  let service: AddonUpdateService;

  function createPendingUpdate(overrides: Partial<Addon> = {}): Addon {
    return {
      id: "addon-1",
      name: "Baganator",
      installationId: installation.id,
      autoUpdateEnabled: true,
      installedVersion: "1.1.0",
      latestVersion: "1.2.0",
      gameVersion: ["12.1.5"],
      isIgnored: false,
      ...overrides,
    } as Addon;
  }

  beforeEach(() => {
    installation = {
      id: "install-1",
      clientType: WowClientType.Retail,
      gameVersion: "12.1.5",
    } as WowInstallation;
    addons = [];
    calls = [];
    requests = [];
    errors = [];
    sync = () => Promise.resolve();
    refresh = () => Promise.resolve();
    install = ({ addon }) =>
      Promise.resolve({ addon: { ...addon, installedVersion: addon.latestVersion }, removedAddons: [] });

    service = new AddonUpdateService({
      syncAll: () => {
        calls.push("sync");
        return sync();
      },
      getAutoUpdateAddons: () => {
        calls.push("read addons");
        return addons;
      },
      refreshGameVersions: () => {
        calls.push("refresh");
        return refresh();
      },
      getInstallations: () => [installation],
      install: (request) => {
        calls.push("install");
        requests.push(request);
        return install(request);
      },
      log: { info: () => undefined, error: (...args) => errors.push(args) },
    });
  });

  describe("runAutoUpdates", () => {
    it("syncs, reads the game versions again, then updates", async () => {
      const addon = createPendingUpdate();
      addons = [addon];

      const result = await service.runAutoUpdates();

      expect(calls).to.deep.equal(["sync", "read addons", "refresh", "install"]);
      expect(requests).to.deep.equal([{ addon, installType: "update" }]);
      expect(result.skipped).to.deep.equal([]);
      expect(result.updated.map((a) => a.installedVersion)).to.deep.equal(["1.2.0"]);
    });

    it("leaves addons without an update alone", async () => {
      addons = [createPendingUpdate({ installedVersion: "1.2.0" }), createPendingUpdate({ isIgnored: true })];

      expect(await service.runAutoUpdates()).to.deep.equal({ updated: [], skipped: [] });
      expect(requests).to.deep.equal([]);
    });

    it("holds back only the updates that need a newer game version", async () => {
      const tooNew = createPendingUpdate({ id: "too-new", gameVersion: ["12.1.7"] });
      const fine = createPendingUpdate({ id: "fine" });
      addons = [tooNew, fine];

      const result = await service.runAutoUpdates();

      expect(result.updated.map((a) => a.id)).to.deep.equal(["fine"]);
      expect(result.skipped).to.deep.equal([tooNew]);
      expect(requests.map((r) => r.addon)).to.deep.equal([fine]);
    });

    it("still updates what was saved when the sync fails", async () => {
      sync = () => Promise.reject(new Error("Addon providers are not initialized"));
      addons = [createPendingUpdate()];

      expect((await service.runAutoUpdates()).updated).to.have.length(1);
      expect(errors).to.have.length(1);
    });

    it("leaves a failed update out of the result and finishes the rest", async () => {
      addons = [createPendingUpdate({ id: "broken" }), createPendingUpdate({ id: "fine" })];
      const succeed = install;
      install = (request) => (request.addon.id === "broken" ? Promise.reject(new Error("bad zip")) : succeed(request));

      const result = await service.runAutoUpdates();

      expect(result.updated.map((a) => a.id)).to.deep.equal(["fine"]);
      expect(result.skipped).to.deep.equal([]);
    });

    it("shares a run that is still going, and starts a new one after it", async () => {
      addons = [createPendingUpdate()];

      const first = service.runAutoUpdates();
      const second = service.runAutoUpdates();
      expect(await first).to.equal(await second);
      expect(requests).to.have.length(1);

      await service.runAutoUpdates();
      expect(requests).to.have.length(2);
    });
  });

  describe("findGameVersionMismatches", () => {
    it("decides on the version just read, not the one from before", async () => {
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });
      refresh = () => {
        installation.gameVersion = "12.1.7";
        return Promise.resolve();
      };

      expect(await service.findGameVersionMismatches([addon])).to.deep.equal([]);
    });

    it("decides with the saved game version when it cannot be read", async () => {
      refresh = () => Promise.reject(new Error("no product.db"));
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });

      expect(await service.findGameVersionMismatches([addon])).to.deep.equal([{ addon, installation }]);
    });

    it("lets an update through once the user ignored the current game version", async () => {
      installation.ignoredCompatibilityVersion = "12.1.5";
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });

      expect(await service.findGameVersionMismatches([addon])).to.deep.equal([]);
    });

    it("holds back again after the installation moved to another game version", async () => {
      installation.ignoredCompatibilityVersion = "12.1.5";
      installation.gameVersion = "12.1.6";
      const addon = createPendingUpdate({ gameVersion: ["12.1.7"] });

      expect(await service.findGameVersionMismatches([addon])).to.have.length(1);
    });

    it("lets an update through when either version, or the installation, is unknown", async () => {
      expect(await service.findGameVersionMismatches([createPendingUpdate({ gameVersion: undefined })])).to.be.empty;
      expect(await service.findGameVersionMismatches([createPendingUpdate({ installationId: "gone" })])).to.be.empty;

      installation.gameVersion = undefined;
      expect(await service.findGameVersionMismatches([createPendingUpdate({ gameVersion: ["12.1.7"] })])).to.be.empty;
    });

    it("does not hold back updates on a PTR installation", async () => {
      installation.clientType = WowClientType.RetailPtr;

      expect(await service.findGameVersionMismatches([createPendingUpdate({ gameVersion: ["12.1.7"] })])).to.be.empty;
    });
  });
});
