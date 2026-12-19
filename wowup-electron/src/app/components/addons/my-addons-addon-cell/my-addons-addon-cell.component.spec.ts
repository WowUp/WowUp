import { TranslateMessageFormatCompiler } from "ngx-translate-messageformat-compiler";

import { HttpClient, HttpClientModule } from "@angular/common/http";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { TranslateCompiler, TranslateLoader, TranslateModule } from "@ngx-translate/core";

import { httpLoaderFactory } from "../../../app.module";
import { AddonViewModel } from "../../../business-objects/addon-view-model";
import { MatModule } from "../../../modules/mat-module";
import { AddonProviderFactory } from "../../../services/addons/addon.provider.factory";
import { SessionService } from "../../../services/session/session.service";
import { MyAddonsAddonCellComponent } from "./my-addons-addon-cell.component";
import { ADDON_PROVIDER_UNKNOWN } from "../../../../common/constants";
import { BehaviorSubject } from "rxjs";
import { Addon, AddonChannelType, WowClientType } from "wowup-lib-core";

describe("MyAddonsAddonCellComponent", () => {
  let component: MyAddonsAddonCellComponent;
  let fixture: ComponentFixture<MyAddonsAddonCellComponent>;
  let sessionService: SessionService;
  let addonProviderService: jasmine.SpyObj<AddonProviderFactory>;

  beforeEach(async () => {
    sessionService = jasmine.createSpyObj("SessionService", [""], {
      myAddonsCompactVersion$: new BehaviorSubject(false),
    });
    addonProviderService = jasmine.createSpyObj<AddonProviderFactory>("AddonProviderFactory", ["isProviderAvailable"]);
    addonProviderService.isProviderAvailable.and.returnValue(true);

    await TestBed.configureTestingModule({
      declarations: [MyAddonsAddonCellComponent],
      imports: [
        MatModule,
        NoopAnimationsModule,
        HttpClientModule,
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
    })
      .overrideComponent(MyAddonsAddonCellComponent, {
        set: {
          providers: [
            { provide: SessionService, useValue: sessionService },
            { provide: AddonProviderFactory, useValue: addonProviderService },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(MyAddonsAddonCellComponent);
    component = fixture.componentInstance;

    component.listItem = new AddonViewModel({
      name: "Test Tool",
      dependencies: [],
      isIgnored: false,
      isLoadOnDemand: false,
      autoUpdateEnabled: false,
      autoUpdateNotificationsEnabled: false,
      clientType: WowClientType.Retail,
      channelType: AddonChannelType.Stable,
    } as Addon);

    fixture.detectChanges();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  function unknownAddon(overrides: Partial<Addon>): AddonViewModel {
    return new AddonViewModel({
      name: "Patron Offers",
      providerName: ADDON_PROVIDER_UNKNOWN,
      dependencies: [],
      isIgnored: true,
      isLoadOnDemand: true,
      clientType: WowClientType.Retail,
      channelType: AddonChannelType.Stable,
      ...overrides,
    } as Addon);
  }

  it("doesn't warn about a missing dependency when only Blizzard addons are listed", () => {
    const item = unknownAddon({ missingDependencies: ["Blizzard_Professions"] });

    expect(component.hasMissingDependencies(item)).toBeFalse();
  });

  it("warns when a real dependency is missing", () => {
    const item = unknownAddon({ missingDependencies: ["Blizzard_Professions", " Orphan"] });

    expect(component.hasMissingDependencies(item)).toBeTrue();
  });
});
