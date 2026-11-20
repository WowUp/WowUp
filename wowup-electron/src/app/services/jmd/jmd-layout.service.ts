import { combineLatest, Observable } from "rxjs";
import { distinctUntilChanged, map, shareReplay } from "rxjs/operators";

import { Injectable } from "@angular/core";

import { JMD_LIGHT_THEME, JMD_THEME } from "../../../common/constants";
import { AppConfig } from "../../../environments/environment";
import { SessionService } from "../session/session.service";

/** C = "library" (light, top bar), B = "control" (dark, icon rail). */
export type JmdShellVariant = "library" | "control";

/**
 * Local-only JM Dimensions layout: which variant is active, if any.
 *
 * Wago flavor: the shell hosts the Wago ad itself when one is required. CurseForge flavor: its ad lives in
 * the classic tab strip, so the shell is only used when no ad is required (your own CurseForge API key).
 */
@Injectable({
  providedIn: "root",
})
export class JmdLayoutService {
  public readonly variant$: Observable<JmdShellVariant | null>;

  public constructor(sessionService: SessionService) {
    this.variant$ = combineLatest([sessionService.currentTheme$, sessionService.adSpace$]).pipe(
      map(([theme, adRequired]): JmdShellVariant | null => {
        if (!AppConfig.wago.enabled && !(AppConfig.curseforge.enabled && !adRequired)) {
          return null;
        }
        return theme === JMD_LIGHT_THEME ? "library" : theme === JMD_THEME ? "control" : null;
      }),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }
}
