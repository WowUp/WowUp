import { expect } from "chai";
import * as path from "path";
import { AddonChannelType, FsStats, WowClientType, WowInstallation } from "wowup-lib-core";

import { TreeNode } from "../../../src/common/models/ipc-events";
import { WtfBackupMetadataFile } from "../../../src/common/models/wtf";
import { WtfService } from "./wtf.service";

const ROOT = path.join("games", "wow", "_retail_");
const WTF = path.join(ROOT, "WTF");
const ACCOUNTS = path.join(WTF, "Account");
const BACKUP_ROOT = path.join("userdata", "wtf_backups");
const BACKUPS = path.join(BACKUP_ROOT, "install-1");
const NOW = 1_700_000_000_000;

const installation: WowInstallation = {
  id: "install-1",
  clientType: WowClientType.Retail,
  location: path.join(ROOT, "Wow.exe"),
  label: "Retail",
  displayName: "Retail",
  selected: true,
  defaultAddonChannelType: AddonChannelType.Stable,
  defaultAutoUpdate: false,
};

function stats(size: number): FsStats {
  return {
    size,
    birthtimeMs: 1,
    birthtime: new Date(1),
    mtimeMs: 1,
    mtime: new Date(1),
    isFile: true,
    isDirectory: false,
  } as unknown as FsStats;
}

/** Folders and files as plain paths; a zip's contents are kept as the tree it was made from */
class FakeFs {
  public readonly dirs = new Set<string>();
  public readonly files = new Map<string, string>();
  public readonly zips = new Map<string, { files: Map<string, string>; dirs: string[] }>();
  public readonly calls: string[] = [];
  public failUnzip = false;
  public failZip = false;

  public addFile(filePath: string, contents = ""): void {
    this.files.set(filePath, contents);
    this.addDir(path.dirname(filePath));
  }

  public addDir(dirPath: string): void {
    for (let dir = dirPath; dir !== "." && dir !== path.dirname(dir); dir = path.dirname(dir)) {
      this.dirs.add(dir);
    }
  }

  public children(dirPath: string): string[] {
    const names = new Set<string>();
    for (const p of [...this.dirs, ...this.files.keys()]) {
      if (path.dirname(p) === dirPath) {
        names.add(path.basename(p));
      }
    }
    return [...names].sort();
  }

  public tree(dirPath: string): TreeNode {
    const children = this.children(dirPath).map((name) => {
      const child = path.join(dirPath, name);
      if (this.dirs.has(child)) {
        return this.tree(child);
      }
      const contents = this.files.get(child) ?? "";
      return { name, path: child, isDirectory: false, children: [], size: contents.length, hash: `h:${contents}` };
    });
    return { name: path.basename(dirPath), path: dirPath, isDirectory: true, children, size: 0 };
  }

  public removeTree(target: string): void {
    for (const p of [...this.files.keys()]) {
      if (p === target || p.startsWith(target + path.sep)) this.files.delete(p);
    }
    for (const d of [...this.dirs]) {
      if (d === target || d.startsWith(target + path.sep)) this.dirs.delete(d);
    }
  }

  public moveTree(from: string, to: string): void {
    const rebase = (p: string) => to + p.slice(from.length);
    for (const [p, c] of [...this.files]) {
      if (p === from || p.startsWith(from + path.sep)) {
        this.files.delete(p);
        this.files.set(rebase(p), c);
      }
    }
    for (const d of [...this.dirs]) {
      if (d === from || d.startsWith(from + path.sep)) {
        this.dirs.delete(d);
        this.dirs.add(rebase(d));
      }
    }
  }

  public api = {
    pathExists: (p: string) => Promise.resolve(this.dirs.has(p) || this.files.has(p) || this.zips.has(p)),
    createDirectory: (p: string) => {
      this.addDir(p);
      return Promise.resolve();
    },
    listDirectories: (p: string) => Promise.resolve(this.children(p).filter((n) => this.dirs.has(path.join(p, n)))),
    listFiles: (p: string, filter: string) => {
      const ext = filter.replace("*", "");
      const names = [...this.files.keys(), ...this.zips.keys()]
        .filter((f) => path.dirname(f) === p && f.endsWith(ext))
        .map((f) => path.basename(f));
      return Promise.resolve(names.sort());
    },
    statFiles: (paths: string[]) =>
      Promise.resolve(Object.fromEntries(paths.map((p) => [p, stats((this.files.get(p) ?? "zip").length)]))),
    getDirectoryTree: (p: string) => Promise.resolve(this.tree(p)),
    writeFile: (p: string, contents: string) => {
      this.addFile(p, contents);
      return Promise.resolve();
    },
    rename: (from: string, to: string) => {
      this.calls.push(`rename ${from} -> ${to}`);
      this.moveTree(from, to);
      return Promise.resolve();
    },
    remove: (p: string) => {
      this.calls.push(`remove ${p}`);
      this.zips.delete(p);
      this.removeTree(p);
      return Promise.resolve();
    },
    zip: (src: string, zipPath: string) => {
      if (this.failZip) return Promise.reject(new Error("zip failed"));
      const files = new Map<string, string>();
      for (const [p, c] of this.files) {
        if (p.startsWith(src + path.sep)) files.set(p.slice(src.length + 1), c);
      }
      const dirs = [...this.dirs].filter((d) => d.startsWith(src + path.sep)).map((d) => d.slice(src.length + 1));
      this.zips.set(zipPath, { files, dirs });
      return Promise.resolve();
    },
    unzip: (zipPath: string, out: string) => {
      if (this.failUnzip) return Promise.reject(new Error("unzip failed"));
      const zip = this.zips.get(zipPath);
      this.addDir(out);
      zip?.dirs.forEach((d) => this.addDir(path.join(out, d)));
      zip?.files.forEach((c, p) => this.addFile(path.join(out, p), c));
      return Promise.resolve();
    },
    readFileInZip: (zipPath: string, filePath: string) => {
      const contents = this.zips.get(zipPath)?.files.get(filePath);
      return contents === undefined ? Promise.reject(new Error("not in zip")) : Promise.resolve(contents);
    },
  };
}

describe("WtfService", () => {
  let fs: FakeFs;
  let fileCounts: number[];
  let service: WtfService;

  beforeEach(() => {
    fs = new FakeFs();
    fs.addFile(path.join(ACCOUNTS, "ACC1", "SavedVariables", "Baganator.lua"), "bag");
    fs.addFile(path.join(ACCOUNTS, "ACC1", "SavedVariables", "Baganator.lua.bak"), "old");
    fs.addFile(path.join(ACCOUNTS, "ACC1", "Realm", "Char", "SavedVariables", "Details.lua"), "details");
    fs.addDir(path.join(ACCOUNTS, "SavedVariables"));
    fileCounts = [];

    service = new WtfService({
      getInstallations: () => [installation],
      backupRoot: BACKUP_ROOT,
      fs: fs.api,
      now: () => NOW,
      log: { info: () => undefined, error: () => undefined },
    });
  });

  it("reports where the WTF folder and the backups are", () => {
    expect(service.getLocations("install-1")).to.deep.equal({ wtfPath: WTF, backupPath: BACKUPS });
  });

  it("rejects an unknown installation", () => {
    expect(() => service.getLocations("missing")).to.throw("Installation not found: missing");
  });

  it("lists accounts, servers and characters without the SavedVariables folders", async () => {
    expect(await service.getAccounts("install-1")).to.deep.equal(["ACC1"]);
    expect(await service.getServers("install-1", "ACC1")).to.deep.equal(["Realm"]);
    expect(await service.getCharacters("install-1", "ACC1", "Realm")).to.deep.equal(["Char"]);
  });

  it("lists SavedVariables lua files by name", async () => {
    const globals = await service.getGlobalVariables("install-1", "ACC1");
    expect(globals.map((g) => g.name)).to.deep.equal(["Baganator.lua"]);

    const character = await service.getCharacterVariables("install-1", "ACC1", "Realm", "Char");
    expect(character.map((c) => [c.name, c.stats.size])).to.deep.equal([["Details.lua", 7]]);
  });

  it("gives no character variables when the folder can't be read", async () => {
    expect(await service.getCharacterVariables("missing", "a", "b", "c")).to.deep.equal([]);
  });

  it("marks lua files and ignored files in the tree", async () => {
    const tree = await service.getContents("install-1");
    const savedVars = tree.children[0].children[0].children.find((c) => c.name === "SavedVariables");
    const byName = Object.fromEntries(savedVars?.children.map((c) => [c.name, c]) ?? []);

    expect(byName["Baganator.lua"].isLua).to.equal(true);
    expect(byName["Baganator.lua"].ignore).to.equal(false);
    expect(byName["Baganator.lua.bak"].ignore).to.equal(true);
  });

  it("has no backups before the folder exists", async () => {
    expect(await service.getBackupList("install-1")).to.deep.equal([]);
  });

  it("backs up the WTF folder with its metadata and lists the backup", async () => {
    await service.createBackup("install-1", (count) => fileCounts.push(count));

    const zipPath = path.join(BACKUPS, `wtf_${NOW}.zip`);
    const metadata: WtfBackupMetadataFile = JSON.parse(fs.zips.get(zipPath)?.files.get("wowup-meta.json") ?? "{}");
    expect(metadata.createdAt).to.equal(NOW);
    expect(metadata.createdBy).to.equal("manual");
    expect(metadata.contents.map((c) => c.path)).to.include(
      path.join(path.sep + "Account", "ACC1", "SavedVariables", "Baganator.lua"),
    );
    expect(fileCounts).to.deep.equal([metadata.contents.length]);
    // The metadata file only lives in the zip
    expect(fs.files.has(path.join(WTF, "wowup-meta.json"))).to.equal(false);

    const backups = await service.getBackupList("install-1");
    expect(backups.map((b) => [b.fileName, b.error])).to.deep.equal([[`wtf_${NOW}.zip`, undefined]]);
  });

  it("removes the metadata file when zipping fails", async () => {
    fs.failZip = true;

    let error: Error | undefined;
    await service.createBackup("install-1").catch((e: Error) => (error = e));

    expect(error?.message).to.equal("zip failed");
    expect(fs.files.has(path.join(WTF, "wowup-meta.json"))).to.equal(false);
  });

  it("flags a backup whose metadata can't be read", async () => {
    fs.zips.set(path.join(BACKUPS, "broken.zip"), { files: new Map(), dirs: [] });
    fs.addDir(BACKUPS);

    const backups = await service.getBackupList("install-1");

    expect(backups.map((b) => [b.fileName, b.error])).to.deep.equal([["broken.zip", "GENERIC_ERROR"]]);
  });

  it("applies a backup over the current folder", async () => {
    await service.createBackup("install-1");
    fs.addFile(path.join(ACCOUNTS, "ACC1", "SavedVariables", "New.lua"), "new");

    await service.applyBackup("install-1", `wtf_${NOW}.zip`);

    expect(fs.files.has(path.join(ACCOUNTS, "ACC1", "SavedVariables", "New.lua"))).to.equal(false);
    expect(fs.files.get(path.join(ACCOUNTS, "ACC1", "SavedVariables", "Baganator.lua"))).to.equal("bag");
    expect(fs.files.has(path.join(WTF, "wowup-meta.json"))).to.equal(false);
    expect(fs.dirs.has(`${WTF}-wowup`)).to.equal(false);
  });

  it("puts the old folder back when applying fails", async () => {
    await service.createBackup("install-1");
    fs.addFile(path.join(ACCOUNTS, "ACC1", "SavedVariables", "New.lua"), "new");
    fs.failUnzip = true;

    let error: Error | undefined;
    await service.applyBackup("install-1", `wtf_${NOW}.zip`).catch((e: Error) => (error = e));

    expect(error?.message).to.equal("unzip failed");
    expect(fs.files.get(path.join(ACCOUNTS, "ACC1", "SavedVariables", "New.lua"))).to.equal("new");
    expect(fs.dirs.has(`${WTF}-wowup`)).to.equal(false);
  });

  it("only takes a backup's file name, nothing that reaches outside the backup folder", async () => {
    const outside = path.join("..", "other", "wtf_1.zip");

    let applyError: Error | undefined;
    await service.applyBackup("install-1", outside).catch((e: Error) => (applyError = e));
    let deleteError: Error | undefined;
    await service.deleteBackup("install-1", outside).catch((e: Error) => (deleteError = e));

    expect(applyError?.message).to.equal(`Invalid backup file: ${outside}`);
    expect(deleteError?.message).to.equal(`Invalid backup file: ${outside}`);
    expect(fs.calls).to.deep.equal([]);
  });

  it("deletes a backup", async () => {
    await service.createBackup("install-1");

    await service.deleteBackup("install-1", `wtf_${NOW}.zip`);

    expect(await service.getBackupList("install-1")).to.deep.equal([]);
  });
});
