import { expect } from "chai";
import * as Store from "electron-store";
import {
  Addon,
  AddonChannelType,
  AddonDependencyType,
  AddonProvider,
  AddonSearchResult,
  WowClientType,
  WowInstallation,
} from "wowup-lib-core";

import { AddonInstallEvent, InstallAddonRequest } from "../../../src/common/models/addon-install";
import { ProviderLookup } from "../addon-providers/addon-provider-registry";
import { AddonDependencies } from "./addon-dependencies";
import { AddonInstallQueue, AddonInstallQueueHost } from "./addon-install-queue";
import { AddonRepository } from "./addon-repository";
import { FakeAddonStore } from "./addon-store-test-helpers";

const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

const installation = {
  id: "install-1",
  clientType: WowClientType.Retail,
  defaultAddonChannelType: AddonChannelType.Stable,
} as WowInstallation;

const required = (...ids: string[]) =>
  ids.map((externalAddonId) => ({ externalAddonId, type: AddonDependencyType.Required }));

function createAddon(externalId: string, overrides: Partial<Addon> = {}): Addon {
  return {
    id: `id-${externalId}`,
    name: `Addon ${externalId}`,
    providerName: "Curse",
    externalId,
    latestVersion: "1.0.0",
    installationId: installation.id,
    downloadUrl: `https://cdn.test/${externalId}.zip`,
    installedFolderList: [],
    ...overrides,
  } as Addon;
}

interface Setup {
  /** The required dependencies the provider lists for each id */
  requires?: Record<string, string[]>;
  /** External ids whose install fails; can be changed as a test goes on */
  failing?: Set<string>;
  /** Installs wait for `finish` */
  hold?: boolean;
}

function createQueue(setup: Setup = {}) {
  const repository = new AddonRepository(new FakeAddonStore() as unknown as Store);
  const events: AddonInstallEvent[] = [];
  const started: string[] = [];
  const held = new Map<string, () => void>();
  const changed: Array<string | undefined> = [];
  let nextId = 1;

  const curse = {
    getById: (id: string) =>
      Promise.resolve({
        externalId: id,
        name: `Addon ${id}`,
        providerName: "Curse",
        files: [
          {
            channelType: AddonChannelType.Stable,
            version: "1.0.0",
            folders: [`Addon${id}`],
            gameVersion: "110200",
            downloadUrl: `https://cdn.test/${id}.zip`,
            releaseDate: new Date("2026-09-01"),
            dependencies: required(...(setup.requires?.[id] ?? [])),
          },
        ],
      } as unknown as AddonSearchResult),
  } as unknown as AddonProvider;

  const host: AddonInstallQueueHost = {
    installer: {
      installAddon: async ({ addon }: InstallAddonRequest, onPhase = () => undefined) => {
        const id = addon.externalId ?? "";
        started.push(id);
        onPhase("downloading");
        if (setup.hold) {
          await new Promise<void>((resolve) => held.set(id, resolve));
        }
        if (setup.failing?.has(id)) {
          throw new Error(`bad zip ${id}`);
        }
        const installed = { ...addon, installedVersion: addon.latestVersion, installedFolderList: [`Addon${id}`] };
        repository.saveAll([installed]);
        return { addon: installed, removedAddons: [] };
      },
    },
    dependencies: new AddonDependencies({
      getProviders: () => ({ getProvider: () => curse }) as unknown as ProviderLookup,
      getInstallations: () => [installation],
      getInstalledAddons: (id) => repository.getAllForInstallation(id),
      newId: () => `new-${nextId++}`,
      log: silentLog,
    }),
    saveAddon: (addon) => repository.saveAll([addon]),
    onEvent: (event) => events.push(event),
    onInstalled: (id) => changed.push(id),
    log: silentLog,
  };

  const finish = async (id: string) => {
    const resolve = held.get(id);
    if (!resolve) {
      throw new Error(`${id} is not running`);
    }
    held.delete(id);
    resolve();
    await settle();
  };

  return { queue: new AddonInstallQueue(host), host, repository, events, started, changed, finish };
}

/** Lets everything that isn't held run as far as it can */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const install = (addon: Addon) => ({ addon, installType: "install" as const });

/** An event in short: `1001 pending`, `1001 phase downloading`, `1001 dependencies installing 1/2` */
function describeEvent(event: AddonInstallEvent): string {
  const id = event.addon.externalId ?? "";
  switch (event.type) {
    case "phase":
      return `${id} phase ${event.phase}`;
    case "dependencies":
      return `${id} dependencies ${event.state} ${event.completed}/${event.total}`;
    default:
      return `${id} ${event.type}`;
  }
}

async function rejectionOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (e) {
    return e as Error;
  }
  throw new Error("expected a rejection");
}

describe("AddonInstallQueue", () => {
  describe("slots", () => {
    it("should run three installs at a time and report the rest as pending", async () => {
      const { queue, events, started, finish } = createQueue({ hold: true });

      const installs = ["1", "2", "3", "4", "5"].map((id) => queue.install(install(createAddon(id))));
      await settle();

      expect(started).to.deep.equal(["1", "2", "3"]);
      expect(events.filter((e) => e.type === "pending").map((e) => e.addon.externalId)).to.have.length(5);

      await finish("2");
      expect(started).to.deep.equal(["1", "2", "3", "4"]);
      await finish("1");
      expect(started).to.deep.equal(["1", "2", "3", "4", "5"]);

      await finish("3");
      await finish("4");
      await finish("5");
      await Promise.all(installs);
    });

    it("should free the slot of an install that fails", async () => {
      const { queue, started } = createQueue({ failing: new Set(["1", "2", "3"]) });

      const results = await Promise.allSettled(
        ["1", "2", "3", "4"].map((id) => queue.install(install(createAddon(id)))),
      );

      expect(started).to.include("4");
      expect(results.map((r) => r.status)).to.deep.equal(["rejected", "rejected", "rejected", "fulfilled"]);
    });

    it("should let dependencies run while every slot went to a parent waiting on them", async () => {
      const { queue, started, finish } = createQueue({ hold: true });

      const parents = ["1", "2", "3"].map((id) =>
        queue.install(install(createAddon(id, { dependencies: required(`${id}0`) }))),
      );
      await settle();
      await finish("1");
      await finish("2");
      await finish("3");

      expect(started).to.deep.equal(["1", "2", "3", "10", "20", "30"]);
      await finish("10");
      await finish("20");
      await finish("30");
      await Promise.all(parents);
    });
  });

  describe("events", () => {
    it("should report an addon and then its dependencies, in order", async () => {
      const { queue, events } = createQueue();

      const installed = await queue.install(install(createAddon("1001", { dependencies: required("2002") })));

      expect(installed.addon.installedVersion).to.equal("1.0.0");
      expect(events.map(describeEvent)).to.deep.equal([
        "1001 dependencies resolving 0/1",
        "1001 pending",
        "1001 phase downloading",
        "1001 dependencies resolving 0/1",
        "1001 complete",
        "1001 dependencies installing 0/1",
        "2002 pending",
        "2002 phase downloading",
        "2002 complete",
        "1001 dependencies installing 1/1",
        "1001 dependencies complete 1/1",
      ]);
    });

    it("should say nothing about dependencies an addon doesn't have", async () => {
      const { queue, events } = createQueue();

      await queue.install(install(createAddon("1001")));

      expect(events.map(describeEvent)).to.deep.equal(["1001 pending", "1001 phase downloading", "1001 complete"]);
    });

    it("should report a failure with its message, drop the dependencies and reject", async () => {
      const { queue, events, started } = createQueue({ failing: new Set(["1001"]) });

      const error = await rejectionOf(queue.install(install(createAddon("1001", { dependencies: required("2002") }))));

      expect(error.message).to.equal("bad zip 1001");
      expect(events.slice(-2).map(describeEvent)).to.deep.equal(["1001 error", "1001 dependencies complete 0/0"]);
      expect(events.find((e) => e.type === "error")).to.include({ message: "bad zip 1001" });
      expect(started).to.deep.equal(["1001"]);
      expect(queue.getStatus()).to.deep.equal([]);
    });

    it("should not fail an install because nobody could be told about it", async () => {
      const { queue, host } = createQueue();
      host.onEvent = () => {
        throw new Error("window gone");
      };
      host.onInstalled = () => {
        throw new Error("data addon");
      };

      const installed = await queue.install(install(createAddon("1001")));

      expect(installed.addon.installedVersion).to.equal("1.0.0");
    });

    it("should tell the host about every addon installed, dependencies included", async () => {
      const { queue, changed } = createQueue();

      await queue.install(install(createAddon("1001", { dependencies: required("2002") })));

      expect(changed).to.deep.equal([installation.id, installation.id]);
    });
  });

  describe("status", () => {
    it("should list what is queued and running, and nothing once it is done", async () => {
      const { queue, finish } = createQueue({ hold: true });

      const installs = ["1", "2", "3", "4"].map((id) => queue.install(install(createAddon(id))));
      const parent = queue.install(install(createAddon("5", { dependencies: required("50") })));
      await settle();

      expect(queue.getStatus().map(describeEvent)).to.deep.equal([
        "1 phase downloading",
        "2 phase downloading",
        "3 phase downloading",
        "4 pending",
        "5 dependencies resolving 0/1",
        "5 pending",
      ]);

      for (const id of ["1", "2", "3", "4", "5"]) {
        await finish(id);
      }
      expect(queue.getStatus().map(describeEvent)).to.deep.equal([
        "5 dependencies installing 0/1",
        "50 phase downloading",
      ]);

      await finish("50");
      await Promise.all([...installs, parent]);
      expect(queue.getStatus()).to.deep.equal([]);
    });

    it("should share an install that is asked for again, as a reloaded page does", async () => {
      const { queue, started, finish } = createQueue({ hold: true });

      const first = queue.install(install(createAddon("1001")));
      const second = queue.install(install(createAddon("1001")));
      const otherVersion = queue.install(install(createAddon("1001", { latestVersion: "2.0.0" })));
      await settle();

      expect(started).to.deep.equal(["1001", "1001"]);
      expect(second).to.equal(first);
      expect(otherVersion).not.to.equal(first);

      // The second one started replaced the first one's hold, so only that is checked here
      await finish("1001");
      expect((await otherVersion).addon.installedVersion).to.equal("2.0.0");
    });

    it("should carry on with a new window's services", async () => {
      const { queue, host, events, started, finish } = createQueue({ hold: true });
      const later: AddonInstallEvent[] = [];

      const installs = ["1", "2", "3", "4"].map((id) => queue.install(install(createAddon(id))));
      await settle();
      const before = events.length;
      queue.connect({ ...host, onEvent: (event) => later.push(event) });
      await finish("1");

      expect(started).to.deep.equal(["1", "2", "3", "4"]);
      expect(events).to.have.length(before);
      expect(later.map(describeEvent)).to.deep.equal(["1 complete", "4 phase downloading"]);

      for (const id of ["2", "3", "4"]) {
        await finish(id);
      }
      await Promise.all(installs);
    });
  });

  describe("dependencies", () => {
    it("should install them all together, then theirs in turn", async () => {
      const { queue, started } = createQueue({ requires: { "2002": ["4004"] } });

      await queue.install(install(createAddon("1001", { dependencies: required("2002", "3003") })));

      expect(started).to.deep.equal(["1001", "2002", "3003", "4004"]);
    });

    it("should do the same after an update", async () => {
      const { queue, started } = createQueue();

      await queue.install({
        addon: createAddon("1001", { dependencies: required("2002") }),
        installType: "update",
      });

      expect(started).to.deep.equal(["1001", "2002"]);
    });

    it("should stop at a cycle", async () => {
      const { queue, started } = createQueue({ requires: { "2002": ["1001"] } });

      await queue.install(install(createAddon("1001", { dependencies: required("2002") })));

      expect(started).to.deep.equal(["1001", "2002"]);
    });

    it("should install one shared by two parents only once", async () => {
      const { queue, started } = createQueue();

      await Promise.all([
        queue.install(install(createAddon("1", { dependencies: required("2002") }))),
        queue.install(install(createAddon("2", { dependencies: required("2002") }))),
      ]);

      expect(started.filter((id) => id === "2002")).to.have.length(1);
    });

    it("should not fail the parent, or the others, when one fails", async () => {
      const { queue, events, repository } = createQueue({ failing: new Set(["2002"]) });

      await queue.install(install(createAddon("1001", { dependencies: required("2002", "3003") })));

      expect(repository.getByExternalId("3003", "Curse", installation.id)?.installedVersion).to.equal("1.0.0");
      expect(events.map(describeEvent).slice(-1)).to.deep.equal(["1001 dependencies complete 2/2"]);
    });

    it("should not fail the parent when looking them up goes wrong", async () => {
      const { queue, host } = createQueue();
      host.dependencies = { resolveMissing: () => Promise.reject(new Error("store unreadable")) };

      const installed = await queue.install(install(createAddon("1001", { dependencies: required("2002") })));

      expect(installed.addon.installedVersion).to.equal("1.0.0");
    });
  });

  describe("what a failed install leaves saved", () => {
    it("should keep an addon that was to be saved first, and install it on another try", async () => {
      // An import and a provider change both ask for this
      const failing = new Set(["1001"]);
      const { queue, repository } = createQueue({ failing });
      const addon = createAddon("1001");

      await rejectionOf(queue.install({ ...install(addon), originalAddon: createAddon("old"), saveFirst: true }));

      const saved = repository.getById(addon.id);
      expect(saved).to.include({ externalId: "1001" });
      expect(saved?.installedVersion).to.equal(undefined);

      failing.clear();
      await queue.install(install(saved));
      expect(repository.getAll().map((a) => [a.id, a.installedVersion])).to.deep.equal([[addon.id, "1.0.0"]]);
    });

    it("should keep a failed dependency, and install it on another try", async () => {
      const failing = new Set(["2002"]);
      const { queue, repository } = createQueue({ failing });
      await queue.install(install(createAddon("1001", { dependencies: required("2002") })));

      const saved = repository.getByExternalId("2002", "Curse", installation.id);
      expect(saved).not.to.equal(undefined);
      expect(saved?.installedVersion).to.equal(undefined);

      failing.clear();
      await queue.install(install(saved));
      expect(repository.getById(saved?.id)?.installedVersion).to.equal("1.0.0");
    });

    it("should leave nothing behind for an install from search", async () => {
      const { queue, repository } = createQueue({ failing: new Set(["1001"]) });

      await rejectionOf(queue.install(install(createAddon("1001"))));

      expect(repository.getAll()).to.deep.equal([]);
    });
  });
});
