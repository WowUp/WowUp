import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ElectronService } from "../../../services";
import { WarcraftInstallationService } from "../../../services/warcraft/warcraft-installation.service";
import { WarcraftService } from "../../../services/warcraft/warcraft.service";
import { WtfApiService } from "../../../services/api/wtf-api.service";
import { getStandardImports } from "../../../tests/test-helpers";

import { WtfExplorerComponent } from "./wtf-explorer.component";

describe("WtfExplorerComponent", () => {
  let component: WtfExplorerComponent;
  let fixture: ComponentFixture<WtfExplorerComponent>;
  let electronService: ElectronService;
  let warcraftService: WarcraftService;
  let warcraftInstallationService: WarcraftInstallationService;
  let wtfApiService: WtfApiService;

  beforeEach(async () => {
    electronService = jasmine.createSpyObj("ElectronService", [""], {});
    warcraftService = jasmine.createSpyObj("WarcraftService", [""], {});
    warcraftInstallationService = jasmine.createSpyObj("WarcraftInstallationService", [""], {});
    wtfApiService = jasmine.createSpyObj("WtfApiService", [""], {});

    await TestBed.configureTestingModule({
      declarations: [WtfExplorerComponent],
      imports: [getStandardImports()],
    })
      .overrideComponent(WtfExplorerComponent, {
        set: {
          providers: [
            { provide: ElectronService, useValue: electronService },
            { provide: WarcraftService, useValue: warcraftService },
            { provide: WarcraftInstallationService, useValue: warcraftInstallationService },
            { provide: WtfApiService, useValue: wtfApiService },
          ],
        },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(WtfExplorerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });
});
