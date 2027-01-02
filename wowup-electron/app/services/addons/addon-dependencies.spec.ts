import { expect } from "chai";
import {
  Addon,
  AddonChannelType,
  AddonDependencyType,
  AddonProvider,
  AddonSearchResult,
  WowClientType,
  WowInstallation,
} from "wowup-lib-core";

import { ProviderLookup } from "../addon-providers/addon-provider-registry";
import { AddonDependencies } from "./addon-dependencies";

const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

const installation = {
  id: "install-1",
  clientType: WowClientType.Retail,
  defaultAddonChannelType: AddonChannelType.Stable,
} as WowInstallation;

function createAddon(overrides: Partial<Addon> = {}): Addon {
  return {
    id: "addon-1",
    name: "Baganator",
    providerName: "Curse",
    externalId: "1001",
    installationId: installation.id,
    installedFolderList: [],
    ...overrides,
  } as Addon;
}

const required = (...ids: string[]) =>
  ids.map((externalAddonId) => ({ externalAddonId, type: AddonDependencyType.Required }));

interface Setup {
  installed?: Addon[];
  /** Folders each id installs, `Addon<id>` when not listed */
  folders?: Record<string, string[]>;
  /** Ids the provider doesn't have */
  missing?: string[];
  /** Ids whose lookup throws */
  failing?: string[];
}

function createDependencies(setup: Setup = {}) {
  const lookups: string[] = [];
  const batches: string[][] = [];
  let nextId = 1;

  const searchResult = (id: string) =>
    ({
      externalId: id,
      name: `Addon ${id}`,
      providerName: "Curse",
      files: [
        {
          channelType: AddonChannelType.Stable,
          version: "1.0.0",
          folders: setup.folders?.[id] ?? [`Addon${id}`],
          gameVersion: "110200",
          downloadUrl: `https://cdn.test/${id}.zip`,
          releaseDate: new Date("2026-09-01"),
        },
      ],
    }) as unknown as AddonSearchResult;

  const curse = {
    name: "Curse",
    getById: (id: string) => {
      lookups.push(id);
      if (setup.failing?.includes(id)) {
        return Promise.reject(new Error("network"));
      }
      return Promise.resolve(setup.missing?.includes(id) ? undefined : searchResult(id));
    },
    getAll: (_installation: WowInstallation, ids: string[]) => {
      batches.push(ids);
      if (ids.some((id) => setup.failing?.includes(id))) {
        return Promise.reject(new Error("network"));
      }
      return Promise.resolve({
        searchResults: ids.filter((id) => !setup.missing?.includes(id)).map(searchResult),
        errors: [],
      });
    },
  } as unknown as AddonProvider;

  const dependencies = new AddonDependencies({
    getProviders: () =>
      ({ getProvider: (name: string) => (name === "Curse" ? curse : undefined) }) as unknown as ProviderLookup,
    getInstallations: () => [installation],
    getInstalledAddons: () => setup.installed ?? [],
    newId: () => `new-${nextId++}`,
    log: silentLog,
  });

  return { dependencies, lookups, batches };
}

describe("AddonDependencies", () => {
  describe("resolveMissing", () => {
    async function resolvedIds(setup: Setup, parent: Partial<Addon>, pending = new Set<string>()) {
      const { dependencies, lookups } = createDependencies(setup);
      const resolved = await dependencies.resolveMissing(createAddon(parent), pending);
      return { ids: resolved.map((r) => r.addon.externalId), resolved, lookups, pending };
    }

    it("should return an addon to install for each missing dependency, holding its key", async () => {
      const { ids, resolved, pending } = await resolvedIds({}, { dependencies: required("2002", "3003") });

      expect(ids).to.deep.equal(["2002", "3003"]);
      expect(resolved[0].addon).to.include({
        id: "new-1",
        downloadUrl: "https://cdn.test/2002.zip",
        installationId: installation.id,
      });
      expect([...pending]).to.deep.equal(resolved.map((r) => r.pendingKey));
    });

    it("should ignore dependencies that are not required", async () => {
      const { ids, lookups } = await resolvedIds(
        {},
        {
          dependencies: [
            { externalAddonId: "2002", type: AddonDependencyType.Optional },
            { externalAddonId: "3003", type: AddonDependencyType.Embedded },
            { externalAddonId: "4004", type: AddonDependencyType.Other },
          ],
        },
      );

      expect(ids).to.deep.equal([]);
      expect(lookups).to.deep.equal([]);
    });

    it("should skip one installed from the same provider, without looking it up", async () => {
      const { ids, lookups } = await resolvedIds(
        { installed: [createAddon({ id: "dep", externalId: "2002" })] },
        { dependencies: required("2002", "3003") },
      );

      expect(ids).to.deep.equal(["3003"]);
      expect(lookups).to.deep.equal(["3003"]);
    });

    it("should skip one installed from another provider that carries this provider's id", async () => {
      const installed = createAddon({
        providerName: "Wago",
        externalId: "wago-syndicator",
        externalIds: [{ providerName: "Curse", id: "2002" }],
      });

      expect((await resolvedIds({ installed: [installed] }, { dependencies: required("2002") })).ids).to.deep.equal([]);
    });

    it("should not match the same id from a different provider", async () => {
      const installed = createAddon({ providerName: "Wago", externalId: "2002" });

      expect((await resolvedIds({ installed: [installed] }, { dependencies: required("2002") })).ids).to.deep.equal([
        "2002",
      ]);
    });

    it("should skip one whose folders are already installed, and let go of its key", async () => {
      const installed = createAddon({ providerName: "Unknown", externalId: "", installedFolderList: ["Addon2002"] });

      const { ids, pending } = await resolvedIds({ installed: [installed] }, { dependencies: required("2002") });

      expect(ids).to.deep.equal([]);
      expect(pending.size).to.equal(0);
    });

    it("should return only one of two that install the same folder", async () => {
      const { ids, pending } = await resolvedIds(
        { folders: { "2002": ["Shared"], "3003": ["Shared"] } },
        { dependencies: required("2002", "3003") },
      );

      expect(ids).to.deep.equal(["2002"]);
      expect(pending.size).to.equal(1);
    });

    it("should leave out what the provider can't find or fails on, and let go of the keys", async () => {
      const { ids, pending } = await resolvedIds(
        { missing: ["2002"], failing: ["3003"] },
        { dependencies: required("2002", "3003", "4004") },
      );

      expect(ids).to.deep.equal(["4004"]);
      expect(pending.size).to.equal(1);
    });

    it("should leave out one another install is already pulling in", async () => {
      const { dependencies } = createDependencies();
      const pending = new Set<string>();

      const [first, second] = await Promise.all([
        dependencies.resolveMissing(createAddon({ id: "a", dependencies: required("2002") }), pending),
        dependencies.resolveMissing(createAddon({ id: "b", dependencies: required("2002") }), pending),
      ]);

      expect([first.length, second.length]).to.deep.equal([1, 0]);
    });

    it("should find nothing when the provider or installation is missing", async () => {
      const dependencies = required("2002");

      expect((await resolvedIds({}, { dependencies, providerName: "Nope" })).ids).to.deep.equal([]);
      expect((await resolvedIds({}, { dependencies, providerName: undefined })).ids).to.deep.equal([]);
      expect((await resolvedIds({}, { dependencies, installationId: "gone" })).ids).to.deep.equal([]);
    });
  });

  describe("getDetails", () => {
    const request = (...ids: string[]) => ({
      dependencies: required(...ids),
      providerName: "Curse",
      installationId: installation.id,
    });

    it("should fetch the names of those not installed in one call, keeping the given order", async () => {
      const { dependencies, batches } = createDependencies({
        installed: [
          createAddon({
            name: "Syndicator (Wago)",
            providerName: "Wago",
            externalId: "wago-syndicator",
            externalIds: [{ providerName: "Curse", id: "3003" }],
          }),
        ],
      });

      expect(await dependencies.getDetails(request("2002", "3003", "4004"))).to.deep.equal([
        { externalAddonId: "2002", name: "Addon 2002", installed: false },
        { externalAddonId: "3003", name: "Syndicator (Wago)", installed: true },
        { externalAddonId: "4004", name: "Addon 4004", installed: false },
      ]);
      expect(batches).to.deep.equal([["2002", "4004"]]);
    });

    it("should not ask the provider when everything is installed", async () => {
      const { dependencies, batches } = createDependencies({
        installed: [createAddon({ name: "Syndicator", externalId: "2002" })],
      });

      expect(await dependencies.getDetails(request("2002"))).to.deep.equal([
        { externalAddonId: "2002", name: "Syndicator", installed: true },
      ]);
      expect(batches).to.deep.equal([]);
    });

    it("should call one installed when its folders already are", async () => {
      const { dependencies } = createDependencies({
        installed: [createAddon({ providerName: "Unknown", externalId: "", installedFolderList: ["Addon2002"] })],
      });

      expect((await dependencies.getDetails(request("2002")))[0].installed).to.equal(true);
    });

    it("should fall back to the id when the provider is missing, fails or doesn't know it", async () => {
      const unresolved = [{ externalAddonId: "2002", name: "2002", installed: false }];

      expect(
        await createDependencies().dependencies.getDetails({ ...request("2002"), providerName: "Nope" }),
      ).to.deep.equal(unresolved);
      expect(await createDependencies({ failing: ["2002"] }).dependencies.getDetails(request("2002"))).to.deep.equal(
        unresolved,
      );
      expect(await createDependencies({ missing: ["2002"] }).dependencies.getDetails(request("2002"))).to.deep.equal(
        unresolved,
      );
    });

    it("should return nothing for no dependencies", async () => {
      expect(await createDependencies().dependencies.getDetails(request())).to.deep.equal([]);
    });
  });
});
