import { strict as assert } from "assert";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";

import { setLinuxAutostart } from "./linux-autostart";

describe("Linux autostart", () => {
  const app = { name: "WowUpCf", executablePath: "/tmp/.mount_WowUp-example/wowup-cf" };
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), "wowup-autostart-"));
  });

  afterEach(async () => {
    await rm(home, { force: true, recursive: true });
  });

  it("replaces a stale AppImage entry and updates the minimized argument", async () => {
    const appImage = "/home/player/My Apps/WowUp CF.AppImage";
    const autostartDir = join(home, ".config", "autostart");
    const desktopPath = join(autostartDir, "wowup-cf.desktop");
    await mkdir(autostartDir, { recursive: true });
    await writeFile(desktopPath, `Exec=${app.executablePath} --hidden\n`);

    await setLinuxAutostart({ openAtLogin: true, args: ["--hidden"] }, app, { APPIMAGE: appImage }, home);
    const desktopEntry = await readFile(desktopPath, "utf8");
    assert.ok(desktopEntry.startsWith("[Desktop Entry]\n"));
    assert.ok(desktopEntry.includes(`\nExec="${appImage}" --hidden\n`));

    await setLinuxAutostart({ openAtLogin: true }, app, { APPIMAGE: appImage }, home);
    assert.ok((await readFile(desktopPath, "utf8")).includes(`\nExec="${appImage}"\n`));
  });

  it("uses XDG_CONFIG_HOME and removes the entry when autostart is disabled", async () => {
    const configHome = join(home, "settings");
    const desktopPath = join(configHome, "autostart", "wowup-cf.desktop");
    const installedApp = { ...app, executablePath: "/opt/WowUp CF/wowup-cf" };
    const env = { XDG_CONFIG_HOME: configHome, APPIMAGE: "true" };

    await setLinuxAutostart({ openAtLogin: true }, installedApp, env, home);
    assert.ok((await readFile(desktopPath, "utf8")).includes(`\nExec="${installedApp.executablePath}"\n`));

    await setLinuxAutostart({ openAtLogin: false }, installedApp, env, home);
    await assert.rejects(readFile(desktopPath), { code: "ENOENT" });
    await setLinuxAutostart({ openAtLogin: false }, installedApp, env, home);
  });

  it("escapes desktop entry command characters in the AppImage path", async () => {
    const env = { APPIMAGE: '/apps/WowUp "CF" $5% \\ `.AppImage', XDG_CONFIG_HOME: "relative" };

    await setLinuxAutostart({ openAtLogin: true }, app, env, home);
    const desktopEntry = await readFile(join(home, ".config", "autostart", "wowup-cf.desktop"), "utf8");
    const exec = desktopEntry.split("\n").find((line) => line.startsWith("Exec="));
    assert.equal(exec, 'Exec="/apps/WowUp \\\\"CF\\\\" \\\\$5%% \\\\\\\\ \\\\`.AppImage"');
  });
});
