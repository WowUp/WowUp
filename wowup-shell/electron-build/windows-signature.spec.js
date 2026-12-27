const assert = require("assert");
const path = require("path");

const { readSignature, verifyWindowsSignature } = require("./windows-signature");

const GOOD = { status: "Valid", message: "", publisher: "WowUp LLC", timestamped: true };

function createPackager(nodeName = "win32", options = { azureSignOptions: { publisherName: "WowUp LLC" } }) {
  return { platform: { nodeName }, platformSpecificBuildOptions: options };
}

function verify(signature, packager = createPackager(), file = "WowUp.exe") {
  let reads = 0;
  verifyWindowsSignature(packager, file, () => {
    reads++;
    return signature;
  });
  return reads;
}

describe("verifyWindowsSignature", () => {
  it("accepts a valid, timestamped signature from the publisher", () => {
    assert.strictEqual(verify(GOOD), 1);
  });

  it("rejects an unsigned file", () => {
    assert.throws(() => verify({ ...GOOD, status: "NotSigned", publisher: "" }), /no valid signature: NotSigned/);
  });

  it("rejects another publisher", () => {
    assert.throws(() => verify({ ...GOOD, publisher: "Someone Else" }), /signed by "Someone Else"/);
  });

  it("rejects a signature without a timestamp", () => {
    assert.throws(() => verify({ ...GOOD, timestamped: false }), /no timestamp/);
  });

  it("skips other platforms, files that aren't exes and builds that don't use Azure", () => {
    assert.strictEqual(verify(GOOD, createPackager("darwin")), 0);
    assert.strictEqual(verify(GOOD, createPackager(), "WowUp.exe.blockmap"), 0);
    assert.strictEqual(verify(GOOD, createPackager("win32", { signtoolOptions: {} })), 0);
  });
});

describe("readSignature", function () {
  this.timeout(60000);

  before(function () {
    if (process.platform !== "win32") {
      this.skip();
    }
  });

  it("reads a signed file", () => {
    const signature = readSignature(path.join(process.env.SystemRoot, "explorer.exe"));
    assert.strictEqual(signature.status, "Valid");
    assert.strictEqual(signature.publisher, "Microsoft Windows");
    assert.strictEqual(signature.timestamped, true);
  });

  it("reads an unsigned file", () => {
    const signature = readSignature(__filename);
    assert.notStrictEqual(signature.status, "Valid");
    assert.strictEqual(signature.timestamped, false);
  });
});
