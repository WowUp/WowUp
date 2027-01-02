import { expect } from "chai";
import * as Store from "electron-store";
import { Addon, AddonProvider, Toc, WowInstallation } from "wowup-lib-core";

import {
  ADDON_PROVIDER_CURSEFORGE,
  ADDON_PROVIDER_HUB,
  ADDON_PROVIDER_HUB_LEGACY,
  ADDON_PROVIDER_UNKNOWN,
  ADDON_PROVIDER_WOWINTERFACE,
} from "../../../src/common/constants";
import { AddonMaintenanceService } from "./addon-maintenance.service";
import { AddonRepository } from "./addon-repository";
import { FakeAddonStore } from "./addon-store-test-helpers";

const VERSION = "2.27.0";

describe("AddonMaintenanceService", () => {
  let store: FakeAddonStore;
  let installations: WowInstallation[];
  let migratedVersion: unknown;
  let scans: string[];
  let scan: (installationId: string) => Promise<Addon[]>;
  let getTocs: (installationId: string, folderNames: string[]) => Promise<Toc[]>;
  let removed: string[];
  let errors: unknown[][];
  let service: AddonMaintenanceService;

  /** An up to date addon that needs neither migrating nor backfilling */
  function createAddon(overrides: Partial<Addon> = {}): Addon {
    return {
      id: "addon-1",
      name: "Baganator",
      providerName: ADDON_PROVIDER_CURSEFORGE,
      externalId: "1001",
      externalIds: [{ id: "1001", providerName: ADDON_PROVIDER_CURSEFORGE }],
      externalChannel: "Stable",
      installationId: "retail",
      installedExternalReleaseId: "1",
      installedFolderList: ["Baganator"],
      gameVersion: ["12.1.5"],
      autoUpdateEnabled: true,
      autoUpdateNotificationsEnabled: true,
      ...overrides,
    } as Addon;
  }

  function save(...addons: Addon[]): void {
    for (const addon of addons) {
      store.set(addon.id ?? "", addon);
    }
    store.resetCounts();
  }

  /** As saved, without the copy the service may still hold */
  function saved(id = "addon-1"): Addon {
    return [...store.values()].find((addon) => (addon as Addon).id === id) as Addon;
  }

  beforeEach(() => {
    store = new FakeAddonStore();
    installations = [{ id: "retail", displayName: "Retail" } as WowInstallation];
    migratedVersion = VERSION;
    scans = [];
    scan = () => Promise.resolve([]);
    getTocs = () => Promise.resolve([]);
    removed = [];
    errors = [];

    service = new AddonMaintenanceService({
      repository: new AddonRepository(store as unknown as Store),
      getInstallations: () => installations,
      getProviders: () => ({
        getProvider: (name) =>
          name === ADDON_PROVIDER_CURSEFORGE
            ? ({ shouldMigrate: (addon: Addon) => !addon.installedExternalReleaseId } as unknown as AddonProvider)
            : undefined,
        getProviderNames: () => [ADDON_PROVIDER_CURSEFORGE, ADDON_PROVIDER_WOWINTERFACE, ADDON_PROVIDER_HUB],
      }),
      scan: (installationId) => {
        scans.push(installationId);
        return scan(installationId);
      },
      getTocs: (installationId, folderNames) => getTocs(installationId, folderNames),
      appVersion: VERSION,
      getMigratedVersion: () => migratedVersion,
      setMigratedVersion: (version) => (migratedVersion = version),
      onRemoved: (addons) => removed.push(...addons.map((addon) => addon.id ?? "")),
      log: { info: () => undefined, warn: () => undefined, error: (...args) => errors.push(args) },
    });
  });

  describe("orphans", () => {
    it("forgets addons whose installation is gone, or that never had one", async () => {
      save(
        createAddon(),
        createAddon({ id: "gone", installationId: "classic" }),
        createAddon({ id: "legacy", installationId: undefined }),
      );

      await service.runStartup();

      expect([...store.keys()]).to.deep.equal(["addon-1"]);
      expect(removed).to.deep.equal(["gone", "legacy"]);
    });

    it("keeps every addon when there are no installations", async () => {
      installations = [];
      save(createAddon(), createAddon({ id: "legacy", installationId: undefined }));

      await service.runStartup();

      expect(store.size).to.equal(2);
      expect(removed).to.deep.equal([]);
    });

    it("keeps every addon when the installations can't be read", async () => {
      save(createAddon());
      service = new AddonMaintenanceService({
        ...(service as unknown as { deps: ConstructorParameters<typeof AddonMaintenanceService>[0] }).deps,
        getInstallations: () => {
          throw new Error("unreadable");
        },
      });

      await service.runStartup();

      expect(store.size).to.equal(1);
      expect(errors.length).to.be.greaterThan(0);
    });

    it("forgets a removed installation's addons, even the last one's, and only those", () => {
      installations = [];
      save(createAddon(), createAddon({ id: "other", installationId: "classic" }));

      service.forgetInstallation("retail");

      expect([...store.keys()]).to.deep.equal(["other"]);
      expect(removed).to.deep.equal(["addon-1"]);
      expect(store.writes).to.equal(1);
    });
  });

  describe("migration", () => {
    beforeEach(() => {
      migratedVersion = "2.26.0";
    });

    it("is needed once per app version, and not without an installation", async () => {
      expect(service.needsMigration()).to.equal(true);

      await service.runStartup();
      expect(service.needsMigration()).to.equal(false);

      migratedVersion = undefined;
      installations = [];
      expect(service.needsMigration()).to.equal(false);
    });

    it("does nothing for a version that was migrated already", async () => {
      migratedVersion = VERSION;
      save(createAddon({ externalChannel: undefined }));

      await service.runStartup();

      expect(scans).to.deep.equal([]);
      expect(store.writes).to.equal(0);
    });

    it("puts old fields right without a scan when that is all there is to do", async () => {
      save(
        createAddon({
          gameVersion: "9.0.1" as unknown as string[],
          autoUpdateNotificationsEnabled: undefined,
          providerName: ADDON_PROVIDER_HUB_LEGACY,
          externalIds: [{ id: "1001", providerName: ADDON_PROVIDER_HUB }],
        }),
      );

      await service.runStartup();

      expect(saved()).to.deep.include({ gameVersion: ["9.0.1"], providerName: ADDON_PROVIDER_HUB });
      expect(saved().autoUpdateNotificationsEnabled).to.equal(true);
      expect(scans).to.deep.equal([]);
    });

    it("takes what is missing from a scan", async () => {
      save(createAddon({ externalChannel: undefined, installedFolderList: undefined, installedExternalReleaseId: "" }));
      scan = () =>
        Promise.resolve([
          createAddon({
            id: "scan",
            externalLatestReleaseId: "77",
            externalChannel: "Beta",
            installedFolderList: ["A"],
          }),
        ]);

      await service.runStartup();

      expect(saved()).to.deep.include({
        installedExternalReleaseId: "77",
        externalChannel: "Beta",
        installedFolderList: ["A"],
      });
      expect(store.size).to.equal(1);
    });

    it("keeps a setting changed and a release installed while the scan ran", async () => {
      save(
        createAddon({ externalChannel: undefined }),
        createAddon({ id: "updated", externalId: "2002", installedExternalReleaseId: "1" }),
        createAddon({ id: "removed", externalId: "3003" }),
      );
      scan = () => {
        store.set("addon-1", { ...saved(), isIgnored: true });
        store.set("updated", { ...saved("updated"), installedExternalReleaseId: "9", installedAt: "now" });
        store.delete("removed");
        return Promise.resolve([
          createAddon({ externalLatestReleaseId: "77" }),
          createAddon({ externalId: "2002", externalLatestReleaseId: "1" }),
          createAddon({ externalId: "3003" }),
        ]);
      };

      await service.runStartup();

      expect(saved()).to.include({ isIgnored: true, installedExternalReleaseId: "77", externalChannel: "Stable" });
      expect(saved("updated").installedExternalReleaseId).to.equal("9");
      expect(store.size).to.equal(2);
    });

    it("carries on after an installation that failed, and tries again next time", async () => {
      installations.push({ id: "classic", displayName: "Classic" } as WowInstallation);
      save(
        createAddon({ externalChannel: undefined }),
        createAddon({ id: "addon-2", installationId: "classic", externalChannel: undefined }),
      );
      scan = (id) => (id === "retail" ? Promise.reject(new Error("offline")) : Promise.resolve([createAddon()]));

      await service.runStartup();

      expect(scans).to.deep.equal(["retail", "classic"]);
      expect(saved("addon-2").externalChannel).to.equal("Stable");
      expect(migratedVersion).to.equal("2.26.0");
    });
  });

  describe("backfill", () => {
    const toc = { wowInterfaceId: "555", curseProjectId: "1001" } as Toc;

    it("fills in the folder list and the ids the tocs name, in one write", async () => {
      const asked: string[][] = [];
      getTocs = (_id, folderNames) => {
        asked.push(folderNames);
        return Promise.resolve([{ loadOnDemand: "1", wowInterfaceId: "" } as Toc, toc]);
      };
      save(
        createAddon({ externalIds: undefined, installedFolderList: undefined, installedFolders: "A,B" }),
        createAddon({ id: "addon-2", externalIds: undefined }),
      );

      await service.runStartup();

      expect(asked).to.deep.equal([["A", "B"], ["Baganator"]]);
      expect(saved().installedFolderList).to.deep.equal(["A", "B"]);
      expect(saved().externalIds).to.have.deep.members([
        { id: "555", providerName: ADDON_PROVIDER_WOWINTERFACE },
        { id: "1001", providerName: ADDON_PROVIDER_CURSEFORGE },
      ]);
      expect(store.writes).to.equal(1);
    });

    it("keeps a setting changed while the tocs were read", async () => {
      save(createAddon({ externalIds: undefined }));
      getTocs = () => {
        store.set("addon-1", { ...saved(), isIgnored: true });
        return Promise.resolve([toc]);
      };

      await service.runStartup();

      expect(saved().isIgnored).to.equal(true);
      expect(saved().externalIds?.length).to.equal(2);
    });

    it("writes nothing for complete addons, or ones that can't get an id", async () => {
      getTocs = () => Promise.resolve([toc]);
      save(
        createAddon(),
        createAddon({
          id: "unknown",
          providerName: ADDON_PROVIDER_UNKNOWN,
          externalId: undefined,
          externalIds: undefined,
        }),
      );

      await service.runStartup();

      expect(store.writes).to.equal(0);
    });

    it("carries on after an addon whose tocs can't be read", async () => {
      save(
        createAddon({ externalIds: undefined, installedFolderList: ["Broken"] }),
        createAddon({ id: "addon-2", externalIds: undefined }),
      );
      getTocs = (_id, [folder]) => (folder === "Broken" ? Promise.reject(new Error("denied")) : Promise.resolve([toc]));

      await service.runStartup();

      expect(saved().externalIds).to.equal(undefined);
      expect(saved("addon-2").externalIds?.length).to.equal(2);
    });
  });
});
