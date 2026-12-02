import { strict as assert } from "assert";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

import { replaceAppImage } from "./app-image-update";

describe("replaceAppImage", () => {
  let root: string;
  let installDir: string;
  let installedImage: string;
  let downloadedImage: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "wowup-app-image-"));
    installDir = join(root, "installed");
    installedImage = join(installDir, "WowUp CF 2.25.5.AppImage");
    downloadedImage = join(root, "WowUp-CF-2.26.0.AppImage");
    await mkdir(installDir);
    await writeFile(installedImage, "old AppImage");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("replaces the installed AppImage at the same path and keeps its permissions", async () => {
    await chmod(installedImage, 0o700);
    const originalMode = (await stat(installedImage)).mode;
    await writeFile(downloadedImage, "new AppImage");

    await replaceAppImage(downloadedImage, installedImage);

    assert.equal(await readFile(installedImage, "utf8"), "new AppImage");
    assert.equal((await stat(installedImage)).mode, originalMode);
    assert.deepEqual(await readdir(installDir), ["WowUp CF 2.25.5.AppImage"]);
  });

  it("leaves the original AppImage in place and cleans up if staging fails", async () => {
    await assert.rejects(replaceAppImage(downloadedImage, installedImage), { code: "ENOENT" });

    assert.equal(await readFile(installedImage, "utf8"), "old AppImage");
    assert.deepEqual(await readdir(installDir), ["WowUp CF 2.25.5.AppImage"]);
  });
});
