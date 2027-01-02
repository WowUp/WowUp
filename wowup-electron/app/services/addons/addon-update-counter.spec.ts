import { expect } from "chai";
import { Addon } from "wowup-lib-core";

import { AddonUpdateCounts } from "../../../src/common/models/addon-update";
import { AddonUpdateCounter, UPDATE_COUNT_DELAY_MS } from "./addon-update-counter";

describe("AddonUpdateCounter", () => {
  let addons: Addon[];
  let reads: number;
  let sent: AddonUpdateCounts[];
  let listeners: Set<() => void>;
  let counter: AddonUpdateCounter;

  function outdated(installationId: string | undefined, overrides: Partial<Addon> = {}): Addon {
    return { installationId, installedVersion: "1", latestVersion: "2", isIgnored: false, ...overrides } as Addon;
  }

  const change = () => listeners.forEach((listener) => listener());
  const settle = () => new Promise((resolve) => setTimeout(resolve, UPDATE_COUNT_DELAY_MS + 30));

  beforeEach(() => {
    addons = [];
    reads = 0;
    sent = [];
    listeners = new Set();
    counter = new AddonUpdateCounter({
      getAddons: () => {
        reads += 1;
        return addons;
      },
      onStoreChange: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onCounts: (counts) => sent.push(counts),
      log: { error: () => undefined },
    });
    counter.start();
  });

  afterEach(() => counter.stop());

  it("counts the addons with an update, in total and per installation", () => {
    addons = [
      outdated("retail"),
      outdated("retail"),
      outdated("era"),
      outdated(undefined),
      outdated("retail", { isIgnored: true }),
      outdated("retail", { installedVersion: "2" }),
    ];

    expect(counter.getCounts()).to.deep.equal({ total: 4, byInstallation: { retail: 2, era: 1 } });
  });

  it("counts once for many changes in a row", async () => {
    addons = [outdated("retail")];
    for (let i = 0; i < 200; i++) {
      change();
    }
    await settle();

    expect(reads).to.equal(1);
    expect(sent).to.deep.equal([{ total: 1, byInstallation: { retail: 1 } }]);
  });

  it("keeps sending while the changes never pause", async () => {
    const timer = setInterval(change, UPDATE_COUNT_DELAY_MS / 5);
    addons = [outdated("retail")];
    await new Promise((resolve) => setTimeout(resolve, UPDATE_COUNT_DELAY_MS * 3));
    clearInterval(timer);

    expect(sent).to.have.length(1);
  });

  it("says nothing when a change leaves the counts the same", async () => {
    change();
    await settle();
    change();
    await settle();

    expect(sent).to.have.length(1);
  });

  it("sends a count the page has moved on from since it was last sent", async () => {
    addons = [outdated("retail")];
    change();
    await settle();

    addons = [];
    counter.getCounts();
    addons = [outdated("retail")];
    change();
    await settle();

    expect(sent.map((counts) => counts.total)).to.deep.equal([1, 1]);
  });

  it("stops with the window, dropping a count still waiting", async () => {
    change();
    counter.stop();
    await settle();

    expect(listeners.size).to.equal(0);
    expect(sent).to.deep.equal([]);
  });
});
