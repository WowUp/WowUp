import { BehaviorSubject } from "rxjs";
import { filter, map } from "rxjs/operators";

import { Injectable } from "@angular/core";

import * as constants from "../../../common/constants";
import { SelectItem } from "../../models/wowup/select-item";
import { getEnumName, getEnumList } from "wowup-lib-core";
import { WarcraftApiService } from "../api/warcraft-api.service";
import { AddonFolder, Toc, WowClientType } from "wowup-lib-core";
import { InstalledProduct } from "wowup-lib-core";

@Injectable({
  providedIn: "root",
})
export class WarcraftService {
  private readonly _productsSrc = new BehaviorSubject<InstalledProduct[]>([]);
  private readonly _installedClientTypesSrc = new BehaviorSubject<WowClientType[] | undefined>(undefined);
  private readonly _allClientTypes = getEnumList<WowClientType>(WowClientType).filter(
    (clientType) => clientType !== WowClientType.None,
  );

  public readonly products$ = this._productsSrc.asObservable();
  public readonly productsReady$ = this.products$.pipe(filter((products) => Array.isArray(products)));
  public readonly installedClientTypes$ = this._installedClientTypesSrc.asObservable();

  public installedClientTypesSelectItems$ = this._installedClientTypesSrc.pipe(
    filter((clientTypes) => clientTypes !== undefined),
    map((clientTypes) => {
      if (clientTypes === undefined) {
        return [];
      }

      return clientTypes.map((ct): SelectItem<WowClientType> => {
        const clientTypeName = getEnumName(WowClientType, ct).toUpperCase();
        return {
          display: `COMMON.CLIENT_TYPES.${clientTypeName}`,
          value: ct,
        };
      });
    }),
  );

  public constructor(private readonly _warcraftApiService: WarcraftApiService) {}

  public getExecutableName(clientType: WowClientType): Promise<string> {
    return this._warcraftApiService.getExecutableName(clientType);
  }

  public getExecutableExtension(): Promise<string> {
    return this._warcraftApiService.getExecutableExtension();
  }

  /** Whether the file the user picked is there and is a World of Warcraft client */
  public isWowApplication(appPath: string): Promise<boolean> {
    return this._warcraftApiService.isWowApplication(appPath);
  }

  public getAllClientTypes(): WowClientType[] {
    return [...this._allClientTypes];
  }

  public listAddons(installationId: string): Promise<AddonFolder[]> {
    return this._warcraftApiService.listAddons(installationId);
  }

  /** The toc each of these addon folders loads on this installation's client */
  public getAddonTocs(installationId: string, folderNames: string[]): Promise<Toc[]> {
    return this._warcraftApiService.getAddonTocs(installationId, folderNames);
  }

  public showAddonFolder(installationId: string, folderName: string): Promise<void> {
    return this._warcraftApiService.showAddonFolder(installationId, folderName);
  }

  public getClientTypeForBinary(binaryPath: string): Promise<WowClientType> {
    return this._warcraftApiService.getClientTypeForBinary(binaryPath);
  }

  /**
   * @deprecated
   */
  public getLegacyClientLocationKey(clientType: WowClientType): string {
    switch (clientType) {
      case WowClientType.Retail:
        return constants.RETAIL_LOCATION_KEY;
      case WowClientType.Classic:
        return constants.CLASSIC_LOCATION_KEY;
      case WowClientType.ClassicEra:
        return constants.CLASSIC_LOCATION_KEY;
      case WowClientType.RetailPtr:
        return constants.RETAIL_PTR_LOCATION_KEY;
      case WowClientType.ClassicPtr:
        return constants.CLASSIC_PTR_LOCATION_KEY;
      case WowClientType.Beta:
        return constants.BETA_LOCATION_KEY;
      default:
        throw new Error(`Failed to get client location key: ${clientType}, ${getEnumName(WowClientType, clientType)}`);
    }
  }
}
