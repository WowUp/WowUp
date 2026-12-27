import * as _ from "lodash";
import { firstValueFrom, ReplaySubject, Subject } from "rxjs";
import { v4 as uuidv4 } from "uuid";

import { Injectable } from "@angular/core";
import { TranslateService } from "@ngx-translate/core";

import { getEnumName, getWowClientGroupForType } from "wowup-lib-core";
import { ElectronService } from "../electron/electron.service";
import { WarcraftInstallationApiService } from "../api/warcraft-installation-api.service";
import { WarcraftService } from "./warcraft.service";
import { AddonChannelType, WowClientGroup, WowClientType } from "wowup-lib-core";
import { WowInstallation } from "wowup-lib-core";

const DEFAULT_NAME_TOKEN = "{defaultName}";

@Injectable({
  providedIn: "root",
})
export class WarcraftInstallationService {
  private readonly _wowInstallationsSrc = new ReplaySubject<WowInstallation[]>(1);
  private readonly _legacyInstallationSrc = new Subject<WowInstallation[]>();

  private _wowInstallations: WowInstallation[] = [];

  public readonly wowInstallations$ = this._wowInstallationsSrc.asObservable();
  public readonly legacyInstallationSrc$ = this._legacyInstallationSrc.asObservable();

  public constructor(
    private _installationApiService: WarcraftInstallationApiService,
    private _warcraftService: WarcraftService,
    private _translateService: TranslateService,
    private _electronService: ElectronService,
  ) {
    this._wowInstallationsSrc.subscribe((installations) => {
      for (const installation of installations) {
        // Saved display names can be unreliable (e.g. language change,
        // expansion release). Always regenerate them.
        const typeName = getEnumName(WowClientType, installation.clientType);
        this.getDisplayName(installation.label, typeName)
          .then((displayName) => (installation.displayName = displayName))
          .catch(() => {});
      }
      this._wowInstallations = installations;
    });

    this.importWowInstallations().catch((e) => console.error("Failed to import wow installations", e));
  }

  public async reOrderInstallation(installationId: string, direction: number): Promise<void> {
    const installations = await this._installationApiService.reorder(installationId, direction);
    await this.publish(installations);
  }

  public async getWowInstallationsAsync(): Promise<WowInstallation[]> {
    return await this.withDisplayNames(await this._installationApiService.getAll());
  }

  public getWowInstallation(installationId: string | undefined): WowInstallation | undefined {
    if (!installationId) {
      console.warn("getWowInstallation invalid installationId");
      return undefined;
    }

    return this._wowInstallations.find((installation) => installation.id === installationId);
  }

  public async getWowInstallationsByClientType(clientType: WowClientType): Promise<WowInstallation[]> {
    const installations = await this.getWowInstallationsAsync();
    return _.filter(installations, (installation) => installation.clientType === clientType);
  }

  public async getWowInstallationsByClientTypes(clientTypes: WowClientType[]): Promise<WowInstallation[]> {
    const installations = await this.getWowInstallationsAsync();
    return _.filter(installations, (installation) => clientTypes.includes(installation.clientType));
  }

  public async getWowInstallationsByClientGroups(clientGroups: WowClientGroup[]): Promise<WowInstallation[]> {
    const installations = await this.getWowInstallationsAsync();
    return _.filter(installations, (installation) => {
      const clientGroup = getWowClientGroupForType(installation.clientType);
      return clientGroups.includes(clientGroup);
    });
  }

  public async setWowInstallations(wowInstallations: WowInstallation[]): Promise<void> {
    console.log(`Setting wow installations: ${wowInstallations.length}`);
    await this._installationApiService.setAll(wowInstallations);
  }

  public async setSelectedWowInstallation(wowInstallation: WowInstallation): Promise<void> {
    await this._installationApiService.setSelected(wowInstallation.id);
  }

  public async getInstallationDisplayName(wowInstallation: WowInstallation): Promise<string> {
    const typeName = getEnumName(WowClientType, wowInstallation.clientType);
    return await this.getDisplayName(wowInstallation.label, typeName);
  }

  public async updateWowInstallation(wowInstallation: WowInstallation): Promise<void> {
    const typeName = getEnumName(WowClientType, wowInstallation.clientType);
    wowInstallation.displayName = await this.getDisplayName(wowInstallation.label, typeName);

    const storedInstallations = await this._installationApiService.update(wowInstallation);
    await this.publish(storedInstallations);
  }

  public async selectWowClientPath(): Promise<string> {
    const selectionName = this._translateService.instant("COMMON.WOW_EXE_SELECTION_NAME");
    const extensionFilter = await this._warcraftService.getExecutableExtension();
    let dialogResult: Electron.OpenDialogReturnValue;
    if (extensionFilter) {
      dialogResult = await this._electronService.showOpenDialog({
        filters: [{ extensions: [extensionFilter], name: selectionName }],
        properties: ["openFile"],
      });
    } else {
      // platforms like linux don't really fit the rule
      dialogResult = await this._electronService.showOpenDialog({
        properties: ["openFile"],
      });
    }

    if (dialogResult.canceled) {
      return "";
    }

    const selectedPath = _.first(dialogResult.filePaths);
    if (!selectedPath || !selectedPath.endsWith("")) {
      console.warn("No path selected");
      return "";
    }

    return selectedPath;
  }

  public async addInstallation(installation: WowInstallation, notify = true): Promise<void> {
    const installations = await this._installationApiService.add(installation);

    if (notify) {
      await this.publish(installations);
    }
  }

  public async removeWowInstallation(installation: WowInstallation): Promise<void> {
    const installations = await this._installationApiService.remove(installation.id);
    await this.publish(installations);
  }

  public async createWowInstallationForPath(applicationPath: string): Promise<WowInstallation> {
    const clientType = await this._warcraftService.getClientTypeForBinary(applicationPath);
    const typeName = getEnumName(WowClientType, clientType);
    const currentInstallations = await this.getWowInstallationsByClientType(clientType);

    const label = currentInstallations.length
      ? `${DEFAULT_NAME_TOKEN} ${currentInstallations.length + 1}`
      : DEFAULT_NAME_TOKEN;

    const displayName = await this.getDisplayName(label, typeName);

    const installation: WowInstallation = {
      id: uuidv4(),
      clientType: clientType,
      defaultAddonChannelType: AddonChannelType.Stable,
      defaultAutoUpdate: false,
      label: label,
      displayName: displayName,
      location: applicationPath,
      selected: false,
    };

    return installation;
  }

  /** Re-reads the installed game version of every installation from Battle.net */
  public async refreshGameVersions(): Promise<WowInstallation[]> {
    const installations = await this.withDisplayNames(await this._installationApiService.refreshGameVersions());
    const known = this._wowInstallations;
    if (installations.some((inst) => inst.gameVersion !== known.find((k) => k.id === inst.id)?.gameVersion)) {
      this._wowInstallationsSrc.next(installations);
    }
    return installations;
  }

  /** Adds the clients Battle.net installed that aren't here yet, and refreshes the game versions */
  public async importWowInstallations(): Promise<void> {
    try {
      await this._installationApiService.importInstalled();
    } catch (e) {
      console.error("Failed to import wow installations", e);
    }

    this._wowInstallationsSrc.next(await this.getWowInstallationsAsync());
  }

  public async showFolder(installationId: string): Promise<void> {
    await this._installationApiService.showFolder(installationId);
  }

  /** Names come first: listeners copy the display name as soon as the list is sent */
  private async publish(installations: WowInstallation[]): Promise<void> {
    this._wowInstallationsSrc.next(await this.withDisplayNames(installations));
  }

  /** The saved display name may be from an older translation, or from main, which has none */
  private async withDisplayNames(installations: WowInstallation[]): Promise<WowInstallation[]> {
    for (const installation of installations) {
      try {
        installation.displayName = await this.getInstallationDisplayName(installation);
      } catch (e) {
        console.warn(`Failed to regenerate display name: ${installation.label}`, e);
      }
    }
    return installations;
  }

  private async getDisplayName(label: string, typeName: string): Promise<string> {
    const defaultName: string = await firstValueFrom(
      this._translateService.get(`COMMON.CLIENT_TYPES.${typeName.toUpperCase()}`),
    );
    const finalLabel = label.replace(DEFAULT_NAME_TOKEN, defaultName);

    if (finalLabel.includes(DEFAULT_NAME_TOKEN)) {
      throw new Error(`Default token in name: ${label} => ${typeName} `);
    }

    return finalLabel;
  }
}
