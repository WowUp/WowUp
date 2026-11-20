import { combineLatest, Observable } from "rxjs";
import { map } from "rxjs/operators";

import { Component, ElementRef, Input, OnDestroy, ViewChild } from "@angular/core";

import {
  TAB_INDEX_GET_ADDONS,
  TAB_INDEX_MY_ADDONS,
  TAB_INDEX_NEWS,
  TAB_INDEX_SETTINGS,
} from "../../../../common/constants";
import { WagoAdService } from "../../../services/ads/wago-ad.service";
import { SessionService } from "../../../services/session/session.service";
import { WarcraftInstallationService } from "../../../services/warcraft/warcraft-installation.service";

/** C = "library" (light, top bar), B = "control" (dark, icon rail). */
export type JmdShellVariant = "library" | "control";

interface JmdNavItem {
  tabIndex: number;
  titleKey: string;
  icon: string;
  isSelected$: Observable<boolean>;
  isDisabled$: Observable<boolean>;
}

/**
 * Local-only JM Dimensions layout. Replaces the classic tab strip with a top bar (C) or an icon
 * rail (B) and hosts the normal pages, title bar and footer. There is no ad column. On the wago flavor
 * the ad host is only rendered while Wago is enabled without an access key, as Wago requires; on the
 * CurseForge flavor the shell is only used when no ad is required (your own CurseForge API key).
 */
@Component({
  selector: "app-jmd-shell",
  templateUrl: "./jmd-shell.component.html",
  styleUrls: ["./jmd-shell.component.scss"],
})
export class JmdShellComponent implements OnDestroy {
  @Input() public variant: JmdShellVariant = "library";

  @ViewChild("adHost")
  public set adHost(host: ElementRef<HTMLElement> | undefined) {
    this._wagoAdService.setHostElement(host?.nativeElement);
  }

  public readonly adRequired$ = this.sessionService.adSpace$;

  private readonly _addonTabsDisabled$ = combineLatest([
    this._warcraftInstallationService.wowInstallations$,
    this.sessionService.enableAddonTabs$,
  ]).pipe(map(([installations, enabled]) => !enabled || installations.length === 0));

  private readonly _controlsDisabled$ = this.sessionService.enableControls$.pipe(map((enabled) => !enabled));

  public readonly mainNav: JmdNavItem[] = [
    this.navItem(TAB_INDEX_MY_ADDONS, "PAGES.HOME.MY_ADDONS_TAB_TITLE", "fas:dice-d6", this._addonTabsDisabled$),
    this.navItem(
      TAB_INDEX_GET_ADDONS,
      "PAGES.HOME.GET_ADDONS_TAB_TITLE",
      "fas:magnifying-glass",
      this._addonTabsDisabled$,
    ),
    this.navItem(TAB_INDEX_NEWS, "PAGES.HOME.NEWS_TAB_TITLE", "fas:newspaper", this._controlsDisabled$),
  ];

  public readonly settingsNav = this.navItem(
    TAB_INDEX_SETTINGS,
    "PAGES.HOME.OPTIONS_TAB_TITLE",
    "fas:gear",
    this._controlsDisabled$,
  );

  public constructor(
    public sessionService: SessionService,
    private _warcraftInstallationService: WarcraftInstallationService,
    private _wagoAdService: WagoAdService,
  ) {}

  public ngOnDestroy(): void {
    this._wagoAdService.setHostElement(undefined);
  }

  public openSettings(): void {
    this.sessionService.selectedHomeTab = TAB_INDEX_SETTINGS;
  }

  public onSelect(item: JmdNavItem, disabled: boolean | null): void {
    if (disabled) {
      return;
    }
    this.sessionService.selectedHomeTab = item.tabIndex;
  }

  private navItem(tabIndex: number, titleKey: string, icon: string, isDisabled$: Observable<boolean>): JmdNavItem {
    return {
      tabIndex,
      titleKey,
      icon,
      isDisabled$,
      isSelected$: this.sessionService.selectedHomeTab$.pipe(map((selected) => selected === tabIndex)),
    };
  }
}
