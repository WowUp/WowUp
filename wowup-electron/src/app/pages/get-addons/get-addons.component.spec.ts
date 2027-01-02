import { TranslateMessageFormatCompiler } from "ngx-translate-messageformat-compiler";
import { BehaviorSubject, Subject } from "rxjs";

import { OverlayModule } from "@angular/cdk/overlay";
import { HttpClient, HttpClientModule } from "@angular/common/http";
import { CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";
import { ComponentFixture, fakeAsync, flushMicrotasks, TestBed, tick } from "@angular/core/testing";
import { MatDialog } from "@angular/material/dialog";
import { BrowserAnimationsModule } from "@angular/platform-browser/animations";
import { TranslateCompiler, TranslateLoader, TranslateModule } from "@ngx-translate/core";

import { httpLoaderFactory } from "../../app.module";
import { ElectronService } from "../../services";
import { AddonService } from "../../services/addons/addon.service";
import { SessionService } from "../../services/session/session.service";
import { WarcraftService } from "../../services/warcraft/warcraft.service";
import { WowUpService } from "../../services/wowup/wowup.service";
import { GetAddonsComponent } from "./get-addons.component";
import { SnackbarService } from "../../services/snackbar/snackbar.service";
import { WarcraftInstallationService } from "../../services/warcraft/warcraft-installation.service";
import { DownloadCountPipe } from "../../pipes/download-count.pipe";
import { RelativeDurationPipe } from "../../pipes/relative-duration-pipe";
import { MatModule } from "../../modules/mat-module";
import { PipesModule } from "../../modules/pipes.module";
import { AddonProviderFactory } from "../../services/addons/addon.provider.factory";
import { AddonChannelType, WowClientType } from "wowup-lib-core";
import { WowInstallation } from "wowup-lib-core";

describe("GetAddonsComponent", () => {
  let component: GetAddonsComponent;
  let fixture: ComponentFixture<GetAddonsComponent>;
  let electronServiceSpy: any;
  let wowUpServiceSpy: any;
  let sessionServiceSpy: any;
  let addonServiceSpy: any;
  let warcraftServiceSpy: any;
  let snackbarService: SnackbarService;
  let warcraftInstallationService: WarcraftInstallationService;
  let addonProviderService: any;
  let selectedHomeTabSrc: BehaviorSubject<number>;
  let selectedWowInstallationSrc: BehaviorSubject<WowInstallation | undefined>;

  beforeEach(async () => {
    selectedHomeTabSrc = new BehaviorSubject(0);
    selectedWowInstallationSrc = new BehaviorSubject<WowInstallation | undefined>(undefined);
    wowUpServiceSpy = jasmine.createSpyObj("WowUpService", [""], {
      getGetAddonsHiddenColumns: () => Promise.resolve([]),
    });
    sessionServiceSpy = jasmine.createSpyObj(
      "SessionService",
      {
        getSelectedWowInstallation: () => {
          const inst: WowInstallation = {
            defaultAddonChannelType: AddonChannelType.Stable,
            id: "test",
            clientType: WowClientType.Retail,
            location: "C:/fake_wow",
            label: "Wow Unit Test Client",
            displayName: "Wow Unit Test Client",
            defaultAutoUpdate: false,
            selected: true,
          };
          return inst;
        },
      },
      {
        selectedHomeTab$: selectedHomeTabSrc.asObservable(),
        selectedWowInstallation$: selectedWowInstallationSrc.asObservable(),
      }
    );
    warcraftServiceSpy = jasmine.createSpyObj("WarcraftService", [""], {
      installedClientTypesSelectItems$: new BehaviorSubject<WowClientType[] | undefined>(undefined).asObservable(),
    });
    electronServiceSpy = jasmine.createSpyObj("ElectronService", [""], {
      isWin: false,
      isLinux: true,
      isMac: false,
    });
    addonServiceSpy = jasmine.createSpyObj("AddonService", [""], {
      searchError$: new Subject<Error>(),
    });

    snackbarService = jasmine.createSpyObj("SnackbarService", [""], {});
    addonProviderService = jasmine.createSpyObj("AddonProviderFactory", [""], {});

    warcraftInstallationService = jasmine.createSpyObj("WarcraftInstallationService", [""], {
      wowInstallations$: new BehaviorSubject<any[]>([]),
    });

    const testBed = TestBed.configureTestingModule({
      declarations: [GetAddonsComponent],
      imports: [
        MatModule,
        OverlayModule,
        BrowserAnimationsModule,
        HttpClientModule,
        PipesModule,
        TranslateModule.forRoot({
          loader: {
            provide: TranslateLoader,
            useFactory: httpLoaderFactory,
            deps: [HttpClient],
          },
          compiler: {
            provide: TranslateCompiler,
            useClass: TranslateMessageFormatCompiler,
          },
        }),
      ],
      providers: [MatDialog, RelativeDurationPipe, DownloadCountPipe],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
    }).overrideComponent(GetAddonsComponent, {
      set: {
        providers: [
          { provide: AddonService, useValue: addonServiceSpy },
          { provide: SessionService, useValue: sessionServiceSpy },
          { provide: WowUpService, useValue: wowUpServiceSpy },
          { provide: SnackbarService, useValue: snackbarService },
          { provide: ElectronService, useValue: electronServiceSpy },
          { provide: WarcraftService, useValue: warcraftServiceSpy },
          { provide: WarcraftInstallationService, useValue: warcraftInstallationService },
          { provide: AddonProviderFactory, useValue: addonProviderService },
        ],
      },
    });

    await testBed.compileComponents();

    fixture = TestBed.createComponent(GetAddonsComponent);
    component = fixture.componentInstance;

    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.debugElement.nativeElement.remove();
    fixture.destroy();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("switching clients", () => {
    const makeInstallation = (id: string, clientType: WowClientType): WowInstallation => ({
      defaultAddonChannelType: AddonChannelType.Stable,
      id,
      clientType,
      location: `C:/fake_wow/${id}`,
      label: id,
      displayName: id,
      defaultAutoUpdate: false,
      selected: true,
    });

    let onSearchSpy: jasmine.Spy;
    let loadPopularSpy: jasmine.Spy;

    beforeEach(() => {
      sessionServiceSpy.setContextText = jasmine.createSpy("setContextText");
      addonServiceSpy.addonRemoved$ = new Subject<string>();
      wowUpServiceSpy.preferenceChange$ = new Subject<unknown>();
      sessionServiceSpy.enableControls$ = new BehaviorSubject<boolean>(true).asObservable();
      onSearchSpy = spyOn(component, "onSearch");
      loadPopularSpy = spyOn(component as any, "loadPopularAddons");

      // Open the Get Addons tab so the component subscribes to the selected installation
      component.tabIndex = 1;
      selectedHomeTabSrc.next(1);
      selectedWowInstallationSrc.next(makeInstallation("retail", WowClientType.Retail));
      onSearchSpy.calls.reset();
      loadPopularSpy.calls.reset();
    });

    it("keeps the search text and runs the same search for the new client", () => {
      component.query = "deadly boss mods";

      selectedWowInstallationSrc.next(makeInstallation("classic", WowClientType.ClassicEra));

      expect(component.query).toBe("deadly boss mods");
      expect(component.selectedInstallationId).toBe("classic");
      expect(onSearchSpy).toHaveBeenCalledTimes(1);
      expect(loadPopularSpy).not.toHaveBeenCalled();
    });

    it("loads popular addons for the new client when there is no search text", () => {
      component.query = "";

      selectedWowInstallationSrc.next(makeInstallation("classic", WowClientType.ClassicEra));

      expect(onSearchSpy).not.toHaveBeenCalled();
      expect(loadPopularSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("search text selection after switching clients", () => {
    const makeInstallation = (id: string, clientType: WowClientType): WowInstallation => ({
      defaultAddonChannelType: AddonChannelType.Stable,
      id,
      clientType,
      location: `C:/fake_wow/${id}`,
      label: id,
      displayName: id,
      defaultAutoUpdate: false,
      selected: true,
    });

    let enableControlsSrc: BehaviorSubject<boolean>;
    let resolveSearch: (results: unknown[]) => void;

    const searchInput = (): HTMLInputElement =>
      fixture.nativeElement.querySelector(".search-container input") as HTMLInputElement;

    beforeEach(() => {
      sessionServiceSpy.setContextText = jasmine.createSpy("setContextText");
      addonServiceSpy.addonRemoved$ = new Subject<string>();
      wowUpServiceSpy.preferenceChange$ = new Subject<unknown>();
      spyOn(component as any, "loadPopularAddons");

      // Mirror the real session service: searching disables the controls until the search resolves
      enableControlsSrc = new BehaviorSubject<boolean>(true);
      sessionServiceSpy.enableControls$ = enableControlsSrc.asObservable();
      sessionServiceSpy.setEnableControls = jasmine.createSpy("setEnableControls").and.callFake((enabled: boolean) => {
        enableControlsSrc.next(enabled);
      });
      component.enableControls$ = sessionServiceSpy.enableControls$;
      addonServiceSpy.search = jasmine
        .createSpy("search")
        .and.callFake(() => new Promise((resolve) => (resolveSearch = resolve)));

      component.tabIndex = 1;
      selectedHomeTabSrc.next(1);
      selectedWowInstallationSrc.next(makeInstallation("retail", WowClientType.Retail));
      fixture.detectChanges();
    });

    const switchClientWithSearch = (query: string): void => {
      // Type the query the way a user would, so the input holds the text before the client changes
      const input = searchInput();
      input.value = query;
      input.dispatchEvent(new Event("input"));
      component.query = query;
      fixture.detectChanges();
      selectedWowInstallationSrc.next(makeInstallation("classic", WowClientType.ClassicEra));
      fixture.detectChanges();
    };

    it("focuses the search box and selects the text once the search has finished", fakeAsync(() => {
      switchClientWithSearch("deadly boss mods");
      expect(searchInput().disabled).toBeTrue();
      // Let any pending selection run while the search is still in flight
      tick();

      resolveSearch([]);
      flushMicrotasks();
      // Angular applies the enabled state to the input during change detection
      fixture.detectChanges();
      tick();

      const input = searchInput();
      expect(input.disabled).toBeFalse();
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(0);
      expect(input.selectionEnd).toBe("deadly boss mods".length);
    }));

    it("does not take focus while the search is still running", fakeAsync(() => {
      switchClientWithSearch("deadly boss mods");
      tick();
      fixture.detectChanges();

      expect(searchInput().disabled).toBeTrue();
      expect(document.activeElement).not.toBe(searchInput());

      resolveSearch([]);
      tick();
      fixture.detectChanges();
      tick();
    }));

    it("does not focus the search box when Get Addons is not the open tab", fakeAsync(() => {
      switchClientWithSearch("deadly boss mods");
      selectedHomeTabSrc.next(0);

      resolveSearch([]);
      flushMicrotasks();
      fixture.detectChanges();
      tick();

      expect(document.activeElement).not.toBe(searchInput());
    }));
  });
});
