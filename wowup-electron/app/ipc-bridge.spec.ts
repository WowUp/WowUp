import { expect } from "chai";
import type { IpcRenderer } from "electron";
import { EventEmitter } from "events";

import { createIpcBridge } from "./ipc-bridge";

function createBridge() {
  const ipc = new EventEmitter();
  return { ipc, bridge: createIpcBridge(ipc as unknown as IpcRenderer) };
}

describe("createIpcBridge", () => {
  it("passes a listener the arguments without the event", () => {
    const { ipc, bridge } = createBridge();
    const calls: any[][] = [];
    bridge.rendererOn("test", (...args) => calls.push(args));

    ipc.emit("test", { sender: {} }, "a", 1);

    expect(calls).to.deep.equal([["a", 1]]);
  });

  it("removes only the listener whose unsubscribe is called", () => {
    const { ipc, bridge } = createBridge();
    let count = 0;
    const listener = () => count++;
    const unsubscribe = bridge.rendererOn("test", listener);
    bridge.rendererOn("test", listener);

    unsubscribe();
    unsubscribe();
    ipc.emit("test", {});

    expect(count).to.equal(1);
    expect(ipc.listenerCount("test")).to.equal(1);
  });

  it("calls a once listener a single time, without the event", () => {
    const { ipc, bridge } = createBridge();
    const calls: any[][] = [];
    bridge.rendererOnce("test", (...args) => calls.push(args));

    ipc.emit("test", {}, "a");
    ipc.emit("test", {}, "b");

    expect(calls).to.deep.equal([["a"]]);
  });

  it("removes a once listener that hasn't been called", () => {
    const { ipc, bridge } = createBridge();
    bridge.rendererOnce("test", () => undefined)();

    expect(ipc.listenerCount("test")).to.equal(0);
  });
});
