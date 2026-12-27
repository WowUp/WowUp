import * as path from "path";
import { FsStats, WowInstallation } from "wowup-lib-core";

import { TreeNode } from "../../../src/common/models/ipc-events";
import {
  WtfBackup,
  WtfBackupMeta,
  WtfBackupMetadataFile,
  WtfFileStats,
  WtfLocations,
  WtfNode,
} from "../../../src/common/models/wtf";

const WTF_FOLDER = "WTF";
const ACCOUNT_FOLDER = "Account";
const SAVED_VARIABLES_FOLDER = "SavedVariables";
const BACKUP_META_FILENAME = "wowup-meta.json";

export interface WtfFileSystem {
  pathExists: (filePath: string) => Promise<boolean>;
  createDirectory: (dirPath: string) => Promise<void>;
  listDirectories: (dirPath: string) => Promise<string[]>;
  /** File names in `dirPath` matching a glob like "*.lua" */
  listFiles: (dirPath: string, filter: string) => Promise<string[]>;
  statFiles: (filePaths: string[]) => Promise<{ [path: string]: FsStats }>;
  getDirectoryTree: (dirPath: string, includeHash: boolean) => Promise<TreeNode>;
  writeFile: (filePath: string, contents: string) => Promise<void>;
  rename: (srcPath: string, destPath: string) => Promise<void>;
  remove: (filePath: string) => Promise<void>;
  zip: (srcPath: string, zipPath: string) => Promise<void>;
  unzip: (zipPath: string, outputFolder: string) => Promise<void>;
  readFileInZip: (zipPath: string, filePath: string) => Promise<string>;
}

export interface WtfServiceDeps {
  getInstallations: () => WowInstallation[];
  /** The folder every installation's backups go under, one subfolder per installation id */
  backupRoot: string;
  fs: WtfFileSystem;
  now: () => number;
  log: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void };
}

/**
 * An installation's WTF folder: listing accounts, servers, characters and their SavedVariables for the
 * explorer, and zipped backups of the whole folder that can be applied back with a rollback on failure.
 * Everything is addressed by installation id; paths stay here.
 */
export class WtfService {
  public constructor(private readonly deps: WtfServiceDeps) {}

  public getLocations(installationId: string): WtfLocations {
    const installation = this.getInstallation(installationId);
    return { wtfPath: this.getWtfPath(installation), backupPath: this.getBackupPath(installation) };
  }

  /** Every file under WTF as a tree. Hashing makes it much slower */
  public async getContents(installationId: string, includeHash = false): Promise<WtfNode> {
    return this.getWtfContents(this.getInstallation(installationId), includeHash);
  }

  public async getAccounts(installationId: string): Promise<string[]> {
    const folders = await this.deps.fs.listDirectories(this.getAccountsPath(this.getInstallation(installationId)));
    return folders.filter((folder) => folder !== SAVED_VARIABLES_FOLDER);
  }

  public async getServers(installationId: string, account: string): Promise<string[]> {
    const accountPath = path.join(this.getAccountsPath(this.getInstallation(installationId)), account);
    const entries = await this.deps.fs.listDirectories(accountPath);
    return entries.filter((entry) => entry !== SAVED_VARIABLES_FOLDER);
  }

  public getCharacters(installationId: string, account: string, server: string): Promise<string[]> {
    const serverPath = path.join(this.getAccountsPath(this.getInstallation(installationId)), account, server);
    return this.deps.fs.listDirectories(serverPath);
  }

  public async getCharacterVariables(
    installationId: string,
    account: string,
    server: string,
    character: string,
  ): Promise<WtfFileStats[]> {
    try {
      const characterPath = path.join(
        this.getAccountsPath(this.getInstallation(installationId)),
        account,
        server,
        character,
        SAVED_VARIABLES_FOLDER,
      );
      return await this.getLuaFileStats(characterPath);
    } catch (e) {
      this.deps.log.error(e);
      return [];
    }
  }

  public getGlobalVariables(installationId: string, account: string): Promise<WtfFileStats[]> {
    const installation = this.getInstallation(installationId);
    return this.getLuaFileStats(path.join(this.getAccountsPath(installation), account, SAVED_VARIABLES_FOLDER));
  }

  public async getBackupList(installationId: string): Promise<WtfBackup[]> {
    const installation = this.getInstallation(installationId);
    const backupPath = this.getBackupPath(installation);
    if (!(await this.deps.fs.pathExists(backupPath))) {
      return [];
    }

    const zipFiles = (await this.deps.fs.listFiles(backupPath, "*.zip")).map((f) => path.join(backupPath, f));
    const stats = await this.deps.fs.statFiles(zipFiles);

    const backups: WtfBackup[] = [];
    for (const zipFile of zipFiles) {
      const stat = stats[zipFile];
      const backup: WtfBackup = {
        fileName: path.basename(zipFile),
        size: stat.size,
        birthtimeMs: stat.birthtimeMs,
      };

      try {
        const metadata: WtfBackupMetadataFile = JSON.parse(
          await this.deps.fs.readFileInZip(zipFile, BACKUP_META_FILENAME),
        );
        if (!Array.isArray(metadata.contents)) {
          backup.error = "INVALID_CONTENTS";
        } else if (typeof metadata.createdAt !== "number") {
          backup.error = "INVALID_CREATED_AT";
        } else if (typeof metadata.createdBy !== "string") {
          backup.error = "INVALID_CREATED_BY";
        }
      } catch (e) {
        this.deps.log.error("Failed to process backup metadata", zipFile, e);
        backup.error = "GENERIC_ERROR";
      }

      backups.push(backup);
    }

    return backups;
  }

  /**
   * Zip the WTF folder into the installation's backup folder, with a metadata file listing what went in.
   * `onFileCount` hears how many files and folders that is before the zipping starts.
   */
  public async createBackup(installationId: string, onFileCount?: (count: number) => void): Promise<void> {
    const installation = this.getInstallation(installationId);
    await this.deps.fs.createDirectory(this.getBackupPath(installation));

    // A leftover metadata file would end up in its own hashes
    await this.deleteBackupMetadataFile(installation);

    const metadata: WtfBackupMetadataFile = {
      contents: await this.getBackupMetaList(installation),
      createdAt: this.deps.now(),
      createdBy: "manual",
    };
    const metadataPath = path.join(this.getWtfPath(installation), BACKUP_META_FILENAME);
    await this.deps.fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2));

    onFileCount?.(metadata.contents.length);

    try {
      const zipPath = path.join(this.getBackupPath(installation), `wtf_${this.deps.now()}.zip`);
      await this.deps.fs.zip(this.getWtfPath(installation), zipPath);
    } finally {
      await this.deps.fs.remove(metadataPath);
    }
  }

  public async deleteBackup(installationId: string, fileName: string): Promise<void> {
    const fullPath = this.getBackupFilePath(this.getInstallation(installationId), fileName);
    if (!(await this.deps.fs.pathExists(fullPath))) {
      throw new Error("path not found");
    }
    await this.deps.fs.remove(fullPath);
  }

  /**
   * Replace the WTF folder with the backup's contents. The current folder is set aside first and put back
   * if unzipping or the check against the backup's metadata fails.
   */
  public async applyBackup(installationId: string, fileName: string): Promise<void> {
    if (!fileName.endsWith(".zip")) {
      throw new Error(`Invalid backup file: ${fileName}`);
    }

    const installation = this.getInstallation(installationId);
    const wtfPath = this.getWtfPath(installation);
    const fullPath = this.getBackupFilePath(installation, fileName);

    if (!(await this.deps.fs.pathExists(fullPath))) {
      throw new Error("path not found");
    }

    const setAsidePath = `${wtfPath}-wowup`;
    if (await this.deps.fs.pathExists(wtfPath)) {
      this.deps.log.info(`[Wtf] setting aside ${wtfPath}`);
      await this.deps.fs.rename(wtfPath, setAsidePath);
    }

    try {
      await this.deps.fs.unzip(fullPath, wtfPath);
      // Not part of the hashed contents
      await this.deleteBackupMetadataFile(installation);
      await this.checkAppliedBackup(fullPath, installation);
    } catch (e) {
      this.deps.log.info(`[Wtf] rolling back ${wtfPath}`);
      await this.removeIfExists(wtfPath);
      await this.deps.fs.rename(setAsidePath, wtfPath);
      throw e;
    }

    await this.removeIfExists(setAsidePath);
  }

  /** The backup folder itself, for showing it in the file manager */
  public getBackupFolderPath(installationId: string): string {
    return this.getBackupPath(this.getInstallation(installationId));
  }

  private getInstallation(installationId: string): WowInstallation {
    const installation = this.deps.getInstallations().find((inst) => inst.id === installationId);
    if (!installation) {
      throw new Error(`Installation not found: ${installationId}`);
    }
    return installation;
  }

  private getWtfPath(installation: WowInstallation): string {
    return path.join(path.dirname(installation.location), WTF_FOLDER);
  }

  private getAccountsPath(installation: WowInstallation): string {
    return path.join(this.getWtfPath(installation), ACCOUNT_FOLDER);
  }

  private getBackupPath(installation: WowInstallation): string {
    return path.join(this.deps.backupRoot, installation.id);
  }

  /** Only a bare file name, so a request can't reach outside the backup folder */
  private getBackupFilePath(installation: WowInstallation, fileName: string): string {
    if (path.basename(fileName) !== fileName) {
      throw new Error(`Invalid backup file: ${fileName}`);
    }
    return path.join(this.getBackupPath(installation), fileName);
  }

  private async getWtfContents(installation: WowInstallation, includeHash: boolean): Promise<WtfNode> {
    const tree = await this.deps.fs.getDirectoryTree(this.getWtfPath(installation), includeHash);
    return this.toWtfNode(tree);
  }

  private toWtfNode(treeNode: TreeNode): WtfNode {
    const lowerName = treeNode.name.toLowerCase();
    return {
      ...treeNode,
      isLua: path.extname(treeNode.name) === ".lua",
      ignore: lowerName.endsWith(".lua.bak") || lowerName.startsWith("blizzard_"),
      children: treeNode.children.map((child) => this.toWtfNode(child)),
    };
  }

  private async getLuaFileStats(dirPath: string): Promise<WtfFileStats[]> {
    const entries = await this.deps.fs.listFiles(dirPath, "*.lua");
    const stats = await this.deps.fs.statFiles(entries.map((entry) => path.join(dirPath, entry)));
    return Object.keys(stats).map((key) => ({ name: path.basename(key), stats: stats[key] }));
  }

  private async getBackupMetaList(installation: WowInstallation): Promise<WtfBackupMeta[]> {
    const wtfPath = this.getWtfPath(installation);
    const tree = await this.getWtfContents(installation, true);
    return this.flatten([tree]).map((node) => ({
      hash: node.hash,
      isDirectory: node.isDirectory,
      path: node.path.replace(wtfPath, ""),
      size: node.size,
    }));
  }

  /** The unzipped WTF folder against the metadata stored in the zip. Only a count mismatch fails it */
  private async checkAppliedBackup(zipFile: string, installation: WowInstallation): Promise<void> {
    const srcMeta: WtfBackupMetadataFile = JSON.parse(await this.deps.fs.readFileInZip(zipFile, BACKUP_META_FILENAME));
    const expected = srcMeta.contents.filter((meta) => !meta.path.endsWith(BACKUP_META_FILENAME));
    const actual = (await this.getBackupMetaList(installation)).filter(
      (meta) => !meta.path.endsWith(BACKUP_META_FILENAME),
    );

    if (expected.length !== actual.length) {
      throw new Error("Backup content count did not match");
    }

    for (const meta of expected) {
      const match = actual.find((a) => a.path === meta.path);
      if (!match) {
        this.deps.log.info(`[Wtf] matching path not found: ${meta.path}`);
      } else if (match.hash !== meta.hash) {
        this.deps.log.info(`[Wtf] hash mismatch: ${meta.path}`);
      }
    }
  }

  private async deleteBackupMetadataFile(installation: WowInstallation): Promise<void> {
    await this.removeIfExists(path.join(this.getWtfPath(installation), BACKUP_META_FILENAME));
  }

  private async removeIfExists(filePath: string): Promise<void> {
    if (await this.deps.fs.pathExists(filePath)) {
      await this.deps.fs.remove(filePath);
    }
  }

  private flatten(nodes: WtfNode[]): WtfNode[] {
    const flat: WtfNode[] = [];
    for (const node of nodes) {
      flat.push(node, ...this.flatten(node.children));
    }
    return flat;
  }
}
