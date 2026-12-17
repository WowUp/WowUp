import { strict as assert } from "assert";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { AppImageAutoLaunch } from "./appimage-autostart";

describe("AppImageAutoLaunch", () => {
  const mountedBinary = "/tmp/.mount_WowUp/wowup-cf";
  const appImagePath = "/home/player/Applications/WowUp CF 100%.AppImage";
  let configHome: string;
  let autostartDir: string;
  let desktopEntry: string;

  beforeEach(() => {
    configHome = mkdtempSync(join(tmpdir(), "wowup-appimage-autostart-"));
    autostartDir = join(configHome, "autostart");
    desktopEntry = join(autostartDir, "wowup-cf.desktop");
  });

  afterEach(() => {
    rmSync(configHome, { recursive: true, force: true });
  });

  it("repairs the existing entry and quotes the AppImage path for a hidden launch", () => {
    mkdirSync(autostartDir);
    writeFileSync(desktopEntry, `Exec=${mountedBinary} --hidden\n`);

    new AppImageAutoLaunch(appImagePath, { name: "WowUp", isHidden: true }, mountedBinary, configHome).enable();

    const entry = readFileSync(desktopEntry, "utf8");
    assert.ok(entry.includes('Exec="/home/player/Applications/WowUp CF 100%%.AppImage" --hidden\n'));
    assert.deepEqual(readdirSync(autostartDir), ["wowup-cf.desktop"]);
  });

  it("omits the hidden argument for a normal launch and removes the entry when disabled", () => {
    const launcher = new AppImageAutoLaunch(
      appImagePath,
      { name: "WowUp", isHidden: false },
      mountedBinary,
      configHome,
    );
    launcher.enable();
    assert.ok(
      readFileSync(desktopEntry, "utf8").includes('Exec="/home/player/Applications/WowUp CF 100%%.AppImage"\n'),
    );

    launcher.disable();
    launcher.disable();
    assert.deepEqual(readdirSync(autostartDir), []);
  });
});
