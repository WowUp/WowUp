import { ElectronService } from "./electron.service";

class StubbedElectronService extends ElectronService {
  public get isElectron(): boolean {
    return false;
  }
}

describe("ElectronService", () => {
  beforeEach(() => {});

  it("should be created", () => {
    const service: ElectronService = new StubbedElectronService();
    expect(service).toBeTruthy();
  });

  describe("getAppOptions", () => {
    // getAppOptions caches its result, so each case needs its own service
    function getAppOptions(launchArgs: string[]) {
      const service = new StubbedElectronService();
      spyOn(service, "invoke").and.resolveTo(launchArgs);
      return service.getAppOptions();
    }

    it("parses the short -q flag as quit", async () => {
      const options = await getAppOptions(["WowUp.exe", "-q"]);
      expect(options.quit).toBeTrue();
    });

    it("parses the long --quit flag as quit", async () => {
      const options = await getAppOptions(["WowUp.exe", "--quit"]);
      expect(options.quit).toBeTrue();
    });

    it("combines -q with --hidden", async () => {
      const options = await getAppOptions(["WowUp.exe", "--hidden", "-q"]);
      expect(options.quit).toBeTrue();
      expect(options.hidden).toBeTrue();
    });

    it("leaves quit off without a quit flag", async () => {
      const options = await getAppOptions(["WowUp.exe"]);
      expect(options.quit).toBeFalse();
    });
  });
});
