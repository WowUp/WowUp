import { expect } from "chai";
import * as fsp from "fs/promises";
import * as os from "os";
import * as path from "path";

import { prepareDownloadsFolder } from "./downloads-folder";

const log = { error: () => undefined };

describe("prepareDownloadsFolder", () => {
  let root: string;

  beforeEach(async () => {
    root = await fsp.mkdtemp(path.join(os.tmpdir(), "wowup-downloads-"));
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it("creates the folder", async () => {
    const folder = path.join(root, "user", "downloads");

    await prepareDownloadsFolder(folder, log);

    expect(await fsp.readdir(folder)).to.deep.equal([]);
  });

  it("deletes left over files and folders", async () => {
    await fsp.writeFile(path.join(root, "addon.zip"), "zip");
    await fsp.mkdir(path.join(root, "unzipped"));
    await fsp.writeFile(path.join(root, "unzipped", "a.toc"), "toc");

    await prepareDownloadsFolder(root, log);

    expect(await fsp.readdir(root)).to.deep.equal([]);
  });
});
