import { strict as assert } from "node:assert";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offerAppImageMenu } from "./appimage-menu";

describe("AppImage application menu", () => {
  const id = "wowup-cf";
  let root: string;
  let dataDir: string;
  let userData: string;
  let logo: string;
  let appsDir: string;
  let desktop: string;
  let env: NodeJS.ProcessEnv;
  let prompts: number;
  let accept: boolean;

  function offer(platform: NodeJS.Platform = "linux"): Promise<void> {
    return offerAppImageMenu(
      id,
      userData,
      logo,
      () => {
        prompts += 1;
        return Promise.resolve(accept);
      },
      env,
      platform,
    );
  }

  before(function () {
    if (process.platform === "win32") this.skip();
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "appimage-menu-test-"));
    dataDir = join(root, "data");
    userData = join(root, "profile");
    appsDir = join(dataDir, "applications");
    desktop = join(appsDir, id + ".desktop");
    const appDir = join(root, "mount");
    const image = join(root, "App Image 100% $test.AppImage");
    mkdirSync(appDir);
    mkdirSync(userData);
    writeFileSync(image, "", { mode: 0o755 });
    logo = join(root, "wowup_logo_cf.png");
    writeFileSync(logo, "bundle logo");
    writeFileSync(join(appDir, ".DirIcon"), "old Electron icon");
    writeFileSync(
      join(appDir, id + ".desktop"),
      "[Desktop Entry]\nType=Application\nName=Test App\nExec=AppRun --no-sandbox %U\nCategories=Utility;\nStartupWMClass=Test App\n",
    );
    env = { APPIMAGE: image, APPDIR: appDir, XDG_DATA_HOME: dataDir, XDG_DATA_DIRS: join(root, "system") };
    prompts = 0;
    accept = true;
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("registers the real AppImage and a persistent icon after one confirmation", async () => {
    await offer();
    const entry = readFileSync(desktop, "utf8");
    assert.ok(entry.includes("Name=Test App\n"));
    assert.ok(entry.includes('Exec="' + root + '/App Image 100%% \\\\$test.AppImage" %U\n'));
    const icon = join(dataDir, id, "appimage-icon.png");
    assert.ok(entry.includes("Icon=" + icon + "\n"));
    assert.equal(readFileSync(icon, "utf8"), "bundle logo");
    assert.ok(entry.includes("StartupWMClass=Test App\n"));

    const update = join(root, "Updated AppImage");
    renameSync(env.APPIMAGE, update);
    env.APPIMAGE = update;
    await offer();
    assert.equal(prompts, 1);
    assert.ok(readFileSync(desktop, "utf8").includes('Exec="' + update + '" %U\n'));
    assert.deepEqual(readdirSync(appsDir), [id + ".desktop"]);
  });

  it("waits for the bundle logo instead of falling back to the AppImage icon", async () => {
    rmSync(logo);
    await offer();
    assert.equal(prompts, 0);
    assert.equal(existsSync(desktop), false);

    rmSync(join(env.APPDIR, ".DirIcon"));
    writeFileSync(logo, "bundle logo");
    await offer();
    assert.equal(prompts, 1);
    assert.equal(readFileSync(join(dataDir, id, "appimage-icon.png"), "utf8"), "bundle logo");
  });

  it("remembers Skip across launches without writing a menu entry", async () => {
    accept = false;
    await offer();
    accept = true;
    await offer();
    assert.equal(prompts, 1);
    assert.equal(existsSync(desktop), false);
  });

  it("leaves externally registered launchers in place", async () => {
    mkdirSync(appsDir, { recursive: true });
    const filename = "appimagekit_abcdef-WowUp-CF.desktop";
    const other = join(appsDir, filename);
    writeFileSync(other, "[Desktop Entry]\nName=Test App\nExec=/some/other/app\n");
    await offer();
    assert.equal(prompts, 0);
    assert.deepEqual(readdirSync(appsDir), [filename]);
  });

  it("offers to repair a missing icon while preserving the existing command", async () => {
    mkdirSync(appsDir, { recursive: true });
    writeFileSync(
      desktop,
      "[Desktop Entry]\nName=Test App\nExec=/my/wrapper %U\nIcon=" + join(root, "missing.png") + "\n",
    );
    await offer();
    await offer();
    assert.equal(prompts, 1);
    const entry = readFileSync(desktop, "utf8");
    assert.ok(entry.includes("Exec=/my/wrapper %U\n"));
    assert.ok(entry.includes("Icon=" + join(dataDir, id, "appimage-icon.png") + "\n"));
    assert.equal(readFileSync(join(dataDir, id, "appimage-icon.png"), "utf8"), "bundle logo");
  });

  it("skips native and extracted launches", async () => {
    await offer("win32");
    env.APPIMAGE = join(env.APPDIR, "AppRun");
    await offer();
    delete env.APPIMAGE;
    await offer();
    assert.equal(prompts, 0);
    assert.equal(existsSync(desktop), false);
  });
});
