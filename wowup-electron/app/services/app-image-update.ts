import { chmod, copyFile, mkdtemp, rename, rm, stat } from "fs/promises";
import { dirname, isAbsolute, join } from "path";

export function getAppImagePath(): string | undefined {
  const appImage = process.env.APPIMAGE;
  return process.platform === "linux" && appImage && isAbsolute(appImage) ? appImage : undefined;
}

/** Install in place so launchers and shortcuts keep pointing to the same AppImage. */
export async function replaceAppImage(downloadedFile: string, appImagePath: string): Promise<void> {
  const { mode } = await stat(appImagePath);
  // The updater cache may be on a different filesystem. Stage next to the original so the rename is atomic.
  const stagingDir = await mkdtemp(join(dirname(appImagePath), ".wowup-update-"));
  const stagedFile = join(stagingDir, "WowUp.AppImage");
  try {
    await copyFile(downloadedFile, stagedFile);
    await chmod(stagedFile, mode & 0o777);
    await rename(stagedFile, appImagePath);
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}
