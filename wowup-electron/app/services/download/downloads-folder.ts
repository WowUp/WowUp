import * as fsp from "fs/promises";
import * as path from "path";

import { remove } from "../../file.utils";

export interface DownloadsFolderLogger {
  error: (...args: unknown[]) => void;
}

/** Creates the downloads folder and deletes what earlier runs left in it. One that can't be deleted is skipped */
export async function prepareDownloadsFolder(folderPath: string, log: DownloadsFolderLogger): Promise<void> {
  await fsp.mkdir(folderPath, { recursive: true });

  for (const name of await fsp.readdir(folderPath)) {
    try {
      await remove(path.join(folderPath, name));
    } catch (e) {
      log.error(`[Downloads] failed to delete ${name}`, e);
    }
  }
}
