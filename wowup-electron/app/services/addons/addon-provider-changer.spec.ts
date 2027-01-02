import { expect } from "chai";
import * as Store from "electron-store";
import {
  Addon,
  AddonChannelType,
  AddonProvider,
  AddonSearchResult,
  WowClientType,
  WowInstallation,
} from "wowup-lib-core";

import { ERROR_ADDON_ALREADY_INSTALLED } from "../../../src/common/constants";
import { QueueInstallRequest } from "../../../src/common/models/addon-install";
import { AddonProviderChanger } from "./addon-provider-changer";
import { AddonRepository } from "./addon-repository";
import { FakeAddonStore } from "./addon-store-test-helpers";

const request = { addonId: "old", externalId: "9009", providerName: "Curse" };

describe("AddonProviderChanger", () => {
  let store: FakeAddonStore;
  /** What the changer did, in order */
  let calls: string[];
  let installs: QueueInstallRequest[];
  let getById: () => Promise<AddonSearchResult | undefined>;
  let install: () => Promise<unknown>;
  let changer: AddonProviderChanger;

  const installation = {
    id: "retail",
    clientType: WowClientType.Retail,
    defaultAddonChannelType: AddonChannelType.Stable,
  } as WowInstallation;
  const searchResult = {
    externalId: "9009",
    name: "Baganator",
    providerName: "Curse",
    files: [{ externalId: "5001", channelType: AddonChannelType.Stable, version: "1.2.0", folders: ["Baganator"] }],
  } as unknown as AddonSearchResult;

  async function rejection(promise: Promise<unknown>): Promise<string> {
    try {
      await promise;
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("expected a rejection");
  }

  beforeEach(() => {
    store = new FakeAddonStore([
      ["old", { id: "old", name: "Baganator", providerName: "Wago", externalId: "abcd1234", installationId: "retail" }],
    ]);
    calls = [];
    installs = [];
    getById = () => Promise.resolve(searchResult);
    install = () => Promise.resolve();
    changer = new AddonProviderChanger({
      repository: new AddonRepository(store as unknown as Store),
      getInstallations: () => [installation],
      getProviders: () => ({
        getProvider: (name) =>
          name === "Curse" ? ({ getById: () => getById() } as unknown as AddonProvider) : undefined,
      }),
      install: (req) => {
        calls.push("install");
        installs.push(req);
        return install();
      },
      forget: (addon) => {
        calls.push(`forget ${addon.id ?? ""}`);
        return Promise.resolve();
      },
      newId: () => "new",
    });
  });

  it("installs the new addon, saved as it is queued, and then forgets the old one", async () => {
    await changer.setProvider(request);

    expect(calls).to.deep.equal(["install", "forget old"]);
    expect(installs[0].addon).to.include({ id: "new", externalId: "9009", providerName: "Curse" });
    expect(installs[0].addon.installationId).to.equal("retail");
    expect(installs[0].originalAddon?.id).to.equal("old");
    expect(installs[0].saveFirst).to.equal(true);
  });

  it("keeps the old addon when the install fails", async () => {
    install = () => Promise.reject(new Error("bad zip"));

    expect(await rejection(changer.setProvider(request))).to.equal("bad zip");
    expect(calls).to.deep.equal(["install"]);
  });

  it("keeps the old addon when the provider fails or doesn't have it", async () => {
    getById = () => Promise.reject(new Error("offline"));
    expect(await rejection(changer.setProvider(request))).to.equal("offline");

    getById = () => Promise.resolve(undefined);
    expect(await rejection(changer.setProvider(request))).to.contain("External addon not found");

    getById = () => Promise.resolve({ ...searchResult, files: [] });
    expect(await rejection(changer.setProvider(request))).to.contain("External addon not found");

    expect(calls).to.deep.equal([]);
  });

  it("refuses an addon that is already installed from that provider", async () => {
    store.set("other", { id: "other", providerName: "Curse", externalId: "9009", installationId: "retail" } as Addon);

    expect(await rejection(changer.setProvider(request))).to.equal(ERROR_ADDON_ALREADY_INSTALLED);
    expect(calls).to.deep.equal([]);
  });

  it("refuses an addon or a provider it doesn't know", async () => {
    expect(await rejection(changer.setProvider({ ...request, addonId: "gone" }))).to.contain("Addon not found");
    expect(await rejection(changer.setProvider({ ...request, providerName: "Nope" }))).to.contain("Provider not found");
  });

  it("changes an addon once when asked twice, and can be asked again after a failure", async () => {
    install = () => Promise.reject(new Error("bad zip"));
    const both = await Promise.allSettled([changer.setProvider(request), changer.setProvider(request)]);
    expect(both.map((r) => r.status)).to.deep.equal(["rejected", "rejected"]);
    expect(installs.length).to.equal(1);

    install = () => Promise.resolve();
    await changer.setProvider(request);
    expect(installs.length).to.equal(2);
  });
});
