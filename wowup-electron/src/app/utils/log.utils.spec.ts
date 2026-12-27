import { writeLog } from "./log.utils";

describe("writeLog", () => {
  it("passes plain values through", () => {
    const write = jasmine.createSpy("write");
    writeLog(write, ["message", 1, { a: 1 }, undefined]);
    expect(write).toHaveBeenCalledOnceWith("message", 1, { a: 1 }, undefined);
  });

  it("sends an error as its stack", () => {
    const write = jasmine.createSpy("write");
    const error = new Error("failed");
    writeLog(write, ["message", error]);
    expect(write).toHaveBeenCalledOnceWith("message", error.stack);
  });

  it("sends text when the values can't be copied", () => {
    const write = jasmine.createSpy("write").and.callFake((...args: unknown[]) => {
      if (args.some((arg) => typeof arg === "object")) {
        throw new Error("An object could not be cloned.");
      }
    });
    writeLog(write, ["message", {}]);
    expect(write.calls.mostRecent().args).toEqual(["message", "[object Object]"]);
  });
});
