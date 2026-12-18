import { expect } from "chai";
import * as fsp from "fs/promises";
import * as os from "os";
import * as path from "path";

import { FileSystemService } from "../files/file-system.service";
import { TocService } from "../toc/toc.service";
import { AddonFolderService } from "./addon-folder.service";

describe("AddonFolderService", () => {
  let tempDir: string;
  let service: AddonFolderService;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), "wowup-addon-folder-"));
    service = new AddonFolderService(new TocService(), new FileSystemService({ error: () => {} }));
  });

  afterEach(async () => {
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  async function writeFile(folder: string, fileName: string, text: string) {
    await fsp.mkdir(path.join(tempDir, folder), { recursive: true });
    await fsp.writeFile(path.join(tempDir, folder, fileName), text);
  }

  it("ignores macOS AppleDouble files when reading an addon's tocs", async () => {
    await writeFile("BagSync", "BagSync.toc", "## Interface: 120100\n## Title: BagSync\n## Version: 19.73");
    await writeFile("BagSync", "BagSync_Mainline.toc", "## Interface: 120100\n## Title: BagSync\n## Version: 19.73");
    // Written by macOS on exFAT drives, one per file; "._" sorts before the real names
    await writeFile("BagSync", "._BagSync.toc", "\u0000\u0005\u0016\u0007\u0000\u0002\u0000\u0000Mac OS X");
    await writeFile("BagSync", "._BagSync_Mainline.toc", "\u0000\u0005\u0016\u0007\u0000\u0002\u0000\u0000Mac OS X");

    const addonFolder = await service.getAddonFolder(tempDir, "BagSync");

    expect(addonFolder?.tocs.map((toc) => toc.fileName).sort()).to.deep.equal(["BagSync.toc", "BagSync_Mainline.toc"]);
  });

  it("skips a folder whose only toc is an AppleDouble file", async () => {
    await writeFile("Leftover", "._Leftover.toc", "\u0000\u0005\u0016\u0007Mac OS X");

    expect(await service.getAddonFolder(tempDir, "Leftover")).to.equal(undefined);
  });
});
