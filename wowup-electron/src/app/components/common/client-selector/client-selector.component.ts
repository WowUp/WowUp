import { Component, Input, OnInit } from "@angular/core";
import { BehaviorSubject, combineLatest, Observable } from "rxjs";
import { map } from "rxjs/operators";
import { WowInstallation } from "wowup-lib-core";
import { AddonUpdateCounts } from "../../../../common/models/addon-update";
import { AddonService } from "../../../services/addons/addon.service";
import { SessionService } from "../../../services/session/session.service";
import { WarcraftInstallationService } from "../../../services/warcraft/warcraft-installation.service";

@Component({
  selector: "app-client-selector",
  templateUrl: "./client-selector.component.html",
  styleUrls: ["./client-selector.component.scss"],
})
export class ClientSelectorComponent implements OnInit {
  @Input() public updates = false;

  public readonly totalAvailableUpdateCt$ = new BehaviorSubject<number>(0);

  public readonly enableControls$ = this._sessionService.enableControls$;

  public readonly selectedWowInstallationId$ = this._sessionService.selectedWowInstallation$.pipe(
    map((wowInstall) => wowInstall?.id),
  );

  public readonly selectedWowInstallationLabel$ = this._sessionService.selectedWowInstallation$.pipe(
    map((wowInstall) => wowInstall?.displayName ?? ""),
  );

  public wowInstallations$: Observable<WowInstallation[]> = combineLatest([
    this._warcraftInstallationService.wowInstallations$,
    this._addonService.updateCounts$,
  ]).pipe(map(([installations, counts]) => this.mapInstallations(installations, counts)));

  public constructor(
    private _addonService: AddonService,
    private _sessionService: SessionService,
    private _warcraftInstallationService: WarcraftInstallationService,
  ) {}

  public ngOnInit(): void {}

  public async onClientChange(evt: any): Promise<void> {
    const val: string = evt.value.toString();
    await this._sessionService.setSelectedWowInstallation(val);
  }

  private mapInstallations(installations: WowInstallation[], counts: AddonUpdateCounts): WowInstallation[] {
    let total = 0;
    for (const inst of installations) {
      inst.availableUpdateCount = counts.byInstallation[inst.id] ?? 0;
      total += inst.availableUpdateCount;
    }

    this.totalAvailableUpdateCt$.next(total);
    return installations;
  }
}
