import { TranslateService } from "@ngx-translate/core";
import { of } from "rxjs";
import { AddonChannelType, WowClientType, WowInstallation } from "wowup-lib-core";

import { WarcraftInstallationApiService } from "../api/warcraft-installation-api.service";
import { ElectronService } from "../electron/electron.service";
import { WarcraftInstallationService } from "./warcraft-installation.service";
import { WarcraftService } from "./warcraft.service";

/** As main saves a client it imported: the display name is the untranslated enum name */
function storedInstallation(id: string): WowInstallation {
  return {
    id,
    clientType: WowClientType.Retail,
    location: `${id}/Wow.exe`,
    label: "{defaultName}",
    displayName: "Retail",
    selected: false,
    defaultAddonChannelType: AddonChannelType.Stable,
    defaultAutoUpdate: false,
  };
}

describe("WarcraftInstallationService", () => {
  let api: jasmine.SpyObj<WarcraftInstallationApiService>;
  let service: WarcraftInstallationService;
  /** The names a listener sees at the moment each list is sent */
  let sentNames: string[][];

  beforeEach(async () => {
    const stored = () => Promise.resolve([storedInstallation("one"), storedInstallation("two")]);
    api = jasmine.createSpyObj<WarcraftInstallationApiService>("WarcraftInstallationApiService", [
      "getAll",
      "importInstalled",
      "add",
      "remove",
      "reorder",
      "update",
    ]);
    api.getAll.and.callFake(stored);
    api.importInstalled.and.callFake(stored);
    api.add.and.callFake(stored);
    api.remove.and.callFake(stored);
    api.reorder.and.callFake(stored);
    api.update.and.callFake(stored);

    const translate = jasmine.createSpyObj<TranslateService>("TranslateService", ["get"]);
    translate.get.and.returnValue(of("World of Warcraft"));

    service = new WarcraftInstallationService(api, {} as WarcraftService, translate, {} as ElectronService);

    sentNames = [];
    await new Promise<void>((resolve) => {
      service.wowInstallations$.subscribe((installations) => {
        sentNames.push(installations.map((installation) => installation.displayName));
        resolve();
      });
    });
  });

  const changes: [string, () => Promise<void>][] = [
    ["reordering", () => service.reOrderInstallation("one", 1)],
    ["adding", () => service.addInstallation(storedInstallation("two"))],
    ["removing", () => service.removeWowInstallation(storedInstallation("three"))],
    ["updating", () => service.updateWowInstallation(storedInstallation("one"))],
  ];

  for (const [name, change] of changes) {
    it(`sends translated names after ${name} a client`, async () => {
      sentNames = [];

      await change();

      expect(sentNames).toEqual([["World of Warcraft", "World of Warcraft"]]);
    });
  }

  it("sends the list again only when main saved another game version", async () => {
    sentNames = [];
    await service.reloadGameVersions();
    expect(sentNames).toEqual([]);

    api.getAll.and.resolveTo([{ ...storedInstallation("one"), gameVersion: "12.1.7" }, storedInstallation("two")]);
    await service.reloadGameVersions();
    expect(sentNames).toEqual([["World of Warcraft", "World of Warcraft"]]);
  });
});
