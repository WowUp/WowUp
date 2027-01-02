import { BehaviorSubject, Observable } from "rxjs";

import { ComponentFixture, TestBed } from "@angular/core/testing";

import { WowInstallation } from "wowup-lib-core";

import { AddonUpdateCounts } from "../../../../common/models/addon-update";
import { PipesModule } from "../../../modules/pipes.module";
import { AddonService } from "../../../services/addons/addon.service";
import { SessionService } from "../../../services/session/session.service";
import { WarcraftInstallationService } from "../../../services/warcraft/warcraft-installation.service";
import { getStandardTestImports } from "../../../utils/test.utils";
import { ClientSelectorComponent } from "./client-selector.component";

describe("ClientSelectorComponent", () => {
  let component: ClientSelectorComponent;
  let fixture: ComponentFixture<ClientSelectorComponent>;

  let addonService;
  let updateCounts: BehaviorSubject<AddonUpdateCounts>;
  let installations: BehaviorSubject<WowInstallation[]>;
  let sessionService;
  let warcraftInstallationService;

  beforeEach(async () => {
    updateCounts = new BehaviorSubject<AddonUpdateCounts>({ total: 0, byInstallation: {} });
    installations = new BehaviorSubject<WowInstallation[]>([]);
    addonService = jasmine.createSpyObj("AddonService", [""], {
      updateCounts$: updateCounts,
    });

    sessionService = jasmine.createSpyObj("SessionService", [""], {
      selectedWowInstallation$: new Observable(),
      enableControls$: new BehaviorSubject(true),
    });

    warcraftInstallationService = jasmine.createSpyObj("WarcraftInstallationService", [""], {
      wowInstallations$: installations,
    });

    await TestBed.configureTestingModule({
      declarations: [ClientSelectorComponent],
      imports: [...getStandardTestImports(), PipesModule],
    })
      .overrideComponent(ClientSelectorComponent, {
        set: {
          providers: [
            { provide: AddonService, useValue: addonService },
            { provide: SessionService, useValue: sessionService },
            { provide: WarcraftInstallationService, useValue: warcraftInstallationService },
          ],
        },
      })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ClientSelectorComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should show each installation's count, and a total that leaves out removed installations", () => {
    let shown: Array<number | undefined> = [];
    const sub = component.wowInstallations$.subscribe((list) => (shown = list.map((i) => i.availableUpdateCount)));
    installations.next([{ id: "retail" }, { id: "era" }] as WowInstallation[]);

    updateCounts.next({ total: 6, byInstallation: { retail: 3, removed: 3 } });
    expect(shown).toEqual([3, 0]);
    expect(component.totalAvailableUpdateCt$.value).toBe(3);

    updateCounts.next({ total: 0, byInstallation: {} });
    expect(shown).toEqual([0, 0]);
    sub.unsubscribe();
  });
});
