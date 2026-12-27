import { expect } from "chai";
import * as path from "path";
import { WowClientType, WowInstallation } from "wowup-lib-core";

import { InstalledAddonsService } from "./installed-addons.service";

describe("InstalledAddonsService", () => {
  const installation = { id: "retail", clientType: WowClientType.Retail } as WowInstallation;
  const calls: unknown[][] = [];
  const service = new InstalledAddonsService({
    getInstallations: () => [installation],
    getAddonFolderPath: () => "AddOns",
    listAddons: (...args) => {
      calls.push(args);
      return Promise.resolve([]);
    },
    getAllTocs: (...args) => {
      calls.push(args);
      return Promise.resolve([]);
    },
  });

  beforeEach(() => {
    calls.length = 0;
  });

  it("looks in the installation's AddOns folder", async () => {
    await service.listAddons("retail");
    await service.getTocs("retail", ["Details"]);

    expect(calls).to.deep.equal([["AddOns"], ["AddOns", ["Details"], WowClientType.Retail]]);
  });

  it("gives the path of an addon's folder", () => {
    expect(service.getFolderPath("retail", "Details")).to.equal(path.join("AddOns", "Details"));
  });

  for (const name of ["", ".", "..", "../Wow.exe", "..\\Wow.exe", "Details/x.exe"]) {
    it(`rejects "${name}" as a folder`, () => {
      expect(() => service.getFolderPath("retail", name)).to.throw("Invalid addon folder");
    });
  }

  it("rejects an unknown installation", () => {
    expect(() => service.listAddons("gone")).to.throw("Installation not found: gone");
  });
});
