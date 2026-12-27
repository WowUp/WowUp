import { expect } from "chai";
import * as path from "path";
import { Addon, AddonChannelType, WowClientType, WowInstallation } from "wowup-lib-core";

import { WowUpDataAddonService, WowUpDataAddonServiceDeps } from "./wowup-data-addon.service";

/** Each installation gets its own AddOns folder, named after its id */
function dataAddonPath(installationId: string): string {
  return path.join(installationId, "AddOns", "wowup_data_addon");
}

function makeInstallation(id: string): WowInstallation {
  return {
    id,
    clientType: WowClientType.Retail,
    location: path.join(id, "Wow.exe"),
    label: id,
    displayName: id,
    selected: false,
    defaultAddonChannelType: AddonChannelType.Stable,
    defaultAutoUpdate: false,
  };
}

function makeAddon(name: string, overrides: Partial<Addon> = {}): Addon {
  return {
    id: `${overrides.installationId ?? "install-1"}-${name}`,
    name,
    installationId: "install-1",
    installedFolderList: [name],
    installedFolders: name,
    installedVersion: "1.0",
    latestVersion: "1.0",
    isIgnored: false,
    autoUpdateEnabled: false,
    ...overrides,
  } as Addon;
}

function makeWowUpAddon(installationId: string, overrides: Partial<Addon> = {}): Addon {
  return makeAddon("WowUp", {
    installationId,
    installedVersion: "2.0",
    latestVersion: "2.0",
    gameVersion: ["11.2.0"],
    ...overrides,
  });
}

describe("WowUpDataAddonService", () => {
  let installations: WowInstallation[];
  let addons: Addon[];
  let files: Map<string, string>;
  let created: string[];
  let copied: [string, string][];
  let compiles: number;
  let errors: unknown[][];
  let service: WowUpDataAddonService;

  beforeEach(() => {
    installations = [makeInstallation("install-1")];
    addons = [makeWowUpAddon("install-1"), makeAddon("Baganator", { latestVersion: "1.1" })];
    files = new Map([
      [path.join("assets", "WowUpAddon", "data.lua.hbs"), "data:{{interfaceVersion}}:{{updatesAvailable}}"],
      [path.join("assets", "WowUpAddon", "wowup_data_addon.toc.hbs"), "toc:{{wowUpAddonVersion}}"],
    ]);
    created = [];
    copied = [];
    compiles = 0;
    errors = [];

    const deps: WowUpDataAddonServiceDeps = {
      getInstallations: () => installations,
      getAddons: (installationId) => addons.filter((addon) => addon.installationId === installationId),
      getAddonFolderPath: (installation) => path.join(installation.id, "AddOns"),
      getAssetPath: (...segments) => path.join("assets", ...segments),
      // A stand-in for handlebars that only knows {{key}}; a list renders as its names
      compileTemplate: (template) => {
        compiles++;
        return (values) =>
          template.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
            const value: unknown = values[key];
            return Array.isArray(value) ? value.map((v: { name: string }) => v.name).join(",") : String(value);
          });
      },
      fs: {
        pathExists: (filePath) => Promise.resolve(files.has(filePath) || created.includes(filePath)),
        createDirectory: (dirPath) => {
          created.push(dirPath);
          return Promise.resolve();
        },
        readFile: (filePath) => Promise.resolve(files.get(filePath) ?? ""),
        writeFile: (filePath, contents) => {
          files.set(filePath, contents);
          return Promise.resolve();
        },
        copy: (sourcePath, destinationPath) => {
          copied.push([sourcePath, destinationPath]);
          files.set(destinationPath, "raw");
          return Promise.resolve();
        },
      },
      now: () => new Date("2026-12-18T00:00:00Z"),
      log: { info: () => undefined, error: (...args) => errors.push(args) },
    };
    service = new WowUpDataAddonService(deps);
  });

  it("writes the updates WowUp won't install on its own", async () => {
    addons.push(
      makeAddon("Ignored", { latestVersion: "2", isIgnored: true }),
      makeAddon("AutoUpdated", { latestVersion: "2", autoUpdateEnabled: true }),
    );

    await service.updateAll();

    const dir = dataAddonPath("install-1");
    expect(created).to.deep.equal([dir]);
    expect(files.get(path.join(dir, "data.lua"))).to.equal("data:110200:Baganator");
    expect(files.get(path.join(dir, "wowup_data_addon.toc"))).to.equal("toc:2.0");
  });

  it("skips an installation without the WowUp addon", async () => {
    addons = [makeAddon("Baganator", { latestVersion: "1.1" })];

    await service.updateAll();

    expect(created).to.deep.equal([]);
  });

  it("copies the icon only when it is missing", async () => {
    await service.updateAll();
    await service.updateAll();

    const dir = dataAddonPath("install-1");
    expect(copied).to.deep.equal([[path.join("assets", "WowUpAddon", "ldbicon.tga"), path.join(dir, "ldbicon.tga")]]);
  });

  it("compiles each template once", async () => {
    await service.updateAll();
    await service.updateAll();

    expect(compiles).to.equal(2);
  });

  it("updates only the installations asked for", async () => {
    installations.push(makeInstallation("install-2"));
    addons.push(makeWowUpAddon("install-2"));

    await service.updateForInstallations(["install-2"]);

    expect(created).to.deep.equal([dataAddonPath("install-2")]);
  });

  it("writes an empty interface version when the WowUp addon has none", async () => {
    addons[0] = makeWowUpAddon("install-1", { gameVersion: undefined });

    await service.updateAll();

    expect(errors.length).to.equal(1);
    expect(files.get(path.join(dataAddonPath("install-1"), "data.lua"))).to.equal("data::Baganator");
  });

  it("is idle only once every running update has been written", async () => {
    installations.push(makeInstallation("install-2"));
    addons.push(makeWowUpAddon("install-2"));
    const releases: (() => void)[] = [];
    const original = service["deps"].fs.writeFile;
    service["deps"].fs.writeFile = async (filePath, contents) => {
      await new Promise<void>((resolve) => releases.push(resolve));
      await original(filePath, contents);
    };
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    const updates = [service.updateAll(), service.updateForInstallations(["install-2"])];
    let idle = false;
    const whenIdle = service.whenIdle().then(() => (idle = true));

    await flush();
    expect(releases.length).to.be.greaterThan(0);
    while (releases.length > 0) {
      expect(idle).to.equal(false);
      releases.shift()?.();
      await flush();
    }
    await whenIdle;

    for (const id of ["install-1", "install-2"]) {
      expect(files.has(path.join(dataAddonPath(id), "wowup_data_addon.toc"))).to.equal(true);
    }
    await Promise.all(updates);
  });

  it("is idle when nothing runs, and after a failed update", async () => {
    await service.whenIdle();

    service["deps"].getInstallations = () => {
      throw new Error("store unreadable");
    };
    const update = service.updateForInstallations(["install-1"]).catch((e: Error) => e.message);
    await service.whenIdle();

    expect(await update).to.equal("store unreadable");
  });

  it("keeps going when one installation fails", async () => {
    installations = [makeInstallation("broken"), makeInstallation("install-1")];
    addons.push(makeWowUpAddon("broken"));
    let calls = 0;
    const original = service["deps"].fs.writeFile;
    service["deps"].fs.writeFile = (filePath, contents) => {
      calls++;
      return filePath.startsWith("broken") ? Promise.reject(new Error("disk full")) : original(filePath, contents);
    };

    await service.updateAll();

    expect(calls).to.be.greaterThan(1);
    expect(errors.length).to.equal(1);
    expect(files.get(path.join(dataAddonPath("install-1"), "data.lua"))).to.equal("data:110200:Baganator");
  });
});
