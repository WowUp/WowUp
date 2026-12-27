import { FsStats } from "wowup-lib-core";

import { TreeNode } from "./ipc-events";

/** A SavedVariables file: its name ("Baganator.lua") and stats */
export interface WtfFileStats {
  name: string;
  stats: FsStats;
}

export interface WtfNode extends TreeNode {
  isLua: boolean;
  ignore: boolean;
  children: WtfNode[];
}

export interface WtfBackupMetadataFile {
  createdBy: string;
  createdAt: number;
  contents: WtfBackupMeta[];
}

export interface WtfBackupMeta {
  path: string;
  isDirectory: boolean;
  size: number;
  hash?: string;
}

export interface WtfBackup {
  fileName: string;
  size: number;
  birthtimeMs: number;
  error?: string;
  metadata?: WtfBackupMetadataFile;
}

/** Where an installation's WTF folder and its backups are, for showing to the user */
export interface WtfLocations {
  wtfPath: string;
  backupPath: string;
}

/** Sent while a backup is made: how many files and folders go into it */
export interface WtfBackupProgress {
  installationId: string;
  fileCount: number;
}
