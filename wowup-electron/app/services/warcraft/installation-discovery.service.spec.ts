import { expect } from "chai";
import * as path from "path";
import { AddonChannelType, InstalledProduct, WowClientType, WowInstallation } from "wowup-lib-core";

import { InstallationDiscoveryService } from "./installation-discovery.service";

const GAME_ROOT = path.join(path.sep, "Games", "World of Warcraft");
const RETAIL_EXE = path.join(GAME_ROOT, "_retail_", "Wow.exe");

function createInstallation(id: string, clientType: WowClientType, location: string): WowInstallation {
  return {
    id,
    clientType,
    location,
    label: "{defaultName}",
    displayName: "",
    selected: false,
    defaultAddonChannelType: AddonChannelType.Stable,
    defaultAutoUpdate: false,
  };
}

function createProduct(clientType: WowClientType, gameVersion?: string, location = GAME_ROOT): InstalledProduct {
  return { clientType, gameVersion, location, name: "" };
}

describe("InstallationDiscoveryService", () => {
  let stored: WowInstallation[];
  let products: InstalledProduct[];
  let agentPath: string;
  let service: InstallationDiscoveryService;

  beforeEach(() => {
    stored = [];
    products = [];
    agentPath = "product.db";
    let nextId = 1;
    service = new InstallationDiscoveryService({
      installations: {
        getAll: () => stored,
        add: (installation) => (stored = [...stored, installation]),
        setGameVersions: (gameVersions) =>
          (stored = stored.map((inst) => ({ ...inst, gameVersion: gameVersions[inst.id] }))),
      },
      getBlizzardAgentPath: () => Promise.resolve(agentPath),
      getInstalledProducts: () => Promise.resolve(products),
      getExecutableName: () => "Wow.exe",
      newId: () => `new-${nextId++}`,
      log: { info: () => undefined, error: () => undefined },
    });
  });

  describe("importInstallations", () => {
    it("adds a client that isn't stored, with its game version", async () => {
      products = [createProduct(WowClientType.Retail, "12.1.5")];

      const [added] = await service.importInstallations();

      expect(added).to.include({
        id: "new-1",
        clientType: WowClientType.Retail,
        location: RETAIL_EXE,
        label: "{defaultName}",
        displayName: "Retail",
        gameVersion: "12.1.5",
      });
    });

    it("skips a client that is stored, whatever the path's case", async () => {
      stored = [createInstallation("retail", WowClientType.Retail, RETAIL_EXE.toUpperCase())];
      products = [createProduct(WowClientType.Retail)];

      expect((await service.importInstallations()).map((inst) => inst.id)).to.deep.equal(["retail"]);
    });

    it("numbers a second client of the same type", async () => {
      const other = path.join(path.sep, "Other", "_retail_", "Wow.exe");
      stored = [createInstallation("other", WowClientType.Retail, other)];
      products = [createProduct(WowClientType.Retail)];

      const added = (await service.importInstallations())[1];

      expect(added.label).to.equal("{defaultName} 2");
      expect(added.displayName).to.equal("Retail 2");
    });

    it("adds nothing without Battle.net", async () => {
      agentPath = "";
      products = [createProduct(WowClientType.Retail)];

      expect(await service.importInstallations()).to.deep.equal([]);
    });
  });

  describe("refreshGameVersions", () => {
    it("records versions and clears those Battle.net doesn't know, adding nothing", async () => {
      const elsewhere = path.join(path.sep, "Other", "Wow.exe");
      stored = [
        createInstallation("retail", WowClientType.Retail, RETAIL_EXE),
        { ...createInstallation("manual", WowClientType.Classic, elsewhere), gameVersion: "1.0.0" },
      ];
      products = [createProduct(WowClientType.Retail, "12.1.5"), createProduct(WowClientType.Beta, "13.0.0")];

      const installations = await service.refreshGameVersions();

      expect(installations.map((inst) => [inst.id, inst.gameVersion])).to.deep.equal([
        ["retail", "12.1.5"],
        ["manual", undefined],
      ]);
    });

    it("clears every version without Battle.net", async () => {
      agentPath = "";
      stored = [{ ...createInstallation("retail", WowClientType.Retail, RETAIL_EXE), gameVersion: "1.0.0" }];

      expect((await service.refreshGameVersions())[0].gameVersion).to.equal(undefined);
    });
  });
});
