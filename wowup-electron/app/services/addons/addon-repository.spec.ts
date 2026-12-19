import { expect } from "chai";
import * as Store from "electron-store";

import { Addon } from "wowup-lib-core";

import { AddonRepository } from "./addon-repository";
import { FakeAddonStore } from "./addon-store-test-helpers";

function createAddon(id: string, installationId: string): Addon {
  return { id, name: id, installationId } as Addon;
}

function createStore(addons: Addon[]): FakeAddonStore {
  return new FakeAddonStore(addons.map((a) => [a.id, a]));
}

describe("AddonRepository", () => {
  describe("saveAll", () => {
    it("saves every addon with one read and one write of the store", () => {
      const store = createStore([createAddon("a", "retail"), createAddon("b", "retail")]);

      new AddonRepository(store as unknown as Store).saveAll([
        { ...createAddon("a", "retail"), name: "changed" },
        createAddon("c", "retail"),
      ]);
      const io = { reads: store.reads, writes: store.writes };

      expect(io).to.deep.equal({ reads: 1, writes: 1 });
      expect([...store.keys()]).to.deep.equal(["a", "b", "c"]);
      expect((store.store.a as Addon).name).to.equal("changed");
    });

    it("doesn't touch the store when there's nothing to save", () => {
      const store = createStore([createAddon("a", "retail")]);
      const repository = new AddonRepository(store as unknown as Store);

      repository.saveAll([]);
      repository.saveAll([{ name: "no id" } as Addon]);

      expect([...store.keys()]).to.deep.equal(["a"]);
      expect(store.writes).to.equal(0);
    });
  });

  describe("getByIds", () => {
    it("finds the saved addons among the ids in one read", () => {
      const store = createStore([createAddon("a", "retail"), createAddon("b", "classic")]);

      const found = new AddonRepository(store as unknown as Store).getByIds(["a", "missing", undefined, "b"]);

      expect([...found.keys()]).to.deep.equal(["a", "b"]);
      expect(store.reads).to.equal(1);
    });

    it("doesn't read the store when given no ids", () => {
      const store = createStore([createAddon("a", "retail")]);

      const found = new AddonRepository(store as unknown as Store).getByIds([undefined]);

      expect(found.size).to.equal(0);
      expect(store.reads).to.equal(0);
    });
  });

  describe("replaceAllForInstallation", () => {
    it("swaps the installation's addons for the new ones", () => {
      const store = createStore([createAddon("old-1", "retail"), createAddon("old-2", "retail")]);

      new AddonRepository(store as unknown as Store).replaceAllForInstallation("retail", [
        createAddon("new-1", "retail"),
      ]);

      expect([...store.keys()]).to.deep.equal(["new-1"]);
    });

    it("reads and writes the store once, however many addons it swaps", () => {
      const store = createStore([createAddon("old-1", "retail"), createAddon("old-2", "retail")]);

      new AddonRepository(store as unknown as Store).replaceAllForInstallation("retail", [
        createAddon("new-1", "retail"),
        createAddon("new-2", "retail"),
      ]);

      expect({ reads: store.reads, writes: store.writes }).to.deep.equal({ reads: 1, writes: 1 });
    });

    it("leaves other installations' addons alone", () => {
      const store = createStore([createAddon("old", "retail"), createAddon("classic-1", "classic")]);

      new AddonRepository(store as unknown as Store).replaceAllForInstallation("retail", []);

      expect([...store.keys()]).to.deep.equal(["classic-1"]);
    });

    it("never leaves two sets behind when called twice in a row", () => {
      const store = createStore([]);
      const controller = new AddonRepository(store as unknown as Store);

      controller.replaceAllForInstallation("retail", [createAddon("a-1", "retail"), createAddon("b-1", "retail")]);
      controller.replaceAllForInstallation("retail", [createAddon("a-2", "retail"), createAddon("b-2", "retail")]);

      expect([...store.keys()]).to.deep.equal(["a-2", "b-2"]);
    });

    it("skips addons without an id", () => {
      const store = createStore([createAddon("old", "retail")]);

      new AddonRepository(store as unknown as Store).replaceAllForInstallation("retail", [
        { name: "no id", installationId: "retail" } as Addon,
        createAddon("new", "retail"),
      ]);

      expect([...store.keys()]).to.deep.equal(["new"]);
    });

    it("does nothing when given bad input", () => {
      const store = createStore([createAddon("old", "retail")]);
      const controller = new AddonRepository(store as unknown as Store);

      controller.replaceAllForInstallation(undefined as unknown as string, []);
      controller.replaceAllForInstallation("retail", undefined as unknown as Addon[]);

      expect([...store.keys()]).to.deep.equal(["old"]);
    });
  });
});
