# UI Decoupling Plan

Tracks progress moving business logic out of the Angular renderer (`src/app/`) and
into the Electron main process (`app/`), so a future UI swap only has to replace thin
API-wrapper services. See `CLAUDE.md` for the overall architecture summary — this file
is the source of truth for what's done vs. pending; update the checkboxes as phases
complete.

Pattern for each phase:
- Business logic + storage access moves into a `Controller` (`app/controllers/`,
  implementing `IpcController`) registered in `app/controllers/index.ts`.
- Renderer gets a thin API service in `src/app/services/api/` that only wraps
  `ipcRenderer.invoke()` — no business logic, no validation.
- Existing renderer services keep their public method signatures where practical so
  consuming components don't need to change; Angular-specific concerns that can't move
  (reactive state via RxJS `Subject`/`ReplaySubject`, `TranslateService`-dependent
  display strings) stay in the renderer and delegate storage/CRUD to the API service.

## Phase 1 — Warcraft Platform Detection ✅ done

- `WarcraftPlatform` (`app/services/warcraft/warcraft-platform.{service,win,mac,linux}.ts`)
- `WarcraftController` (`app/controllers/warcraft/warcraft.controller.ts`)
- `WarcraftApiService` (`src/app/services/api/warcraft-api.service.ts`)
- Old `warcraft.service.{impl,win,mac,linux}.ts` deleted from the renderer.

## Phase 2 — Warcraft Installation CRUD ✅ done

- `WarcraftInstallationController` (`app/controllers/warcraft/warcraft-installation.controller.ts`)
  owns the `wow_installations` electron-store key directly and implements
  add/remove/update/reorder/setSelected/getAll/setAll, including the "already exists" /
  "not found" validation that previously lived in the renderer.
- `WarcraftInstallationApiService` (`src/app/services/api/warcraft-installation-api.service.ts`)
  wraps the new `IPC_WARCRAFT_INSTALLATIONS_*` channels.
- `WarcraftInstallationService` (`src/app/services/warcraft/warcraft-installation.service.ts`)
  keeps its public method signatures (so the ~28 consuming components/services didn't
  need to change), the `wowInstallations$` `ReplaySubject` broadcast, and the
  `TranslateService`-based display-name generation (main process has no i18n), but
  delegates all storage/CRUD to `WarcraftInstallationApiService` instead of talking to
  `PreferenceStorageService` directly.

## Phase 3 — TOC Parsing / Addon Folder Listing ✅ done

- `TocService` (`app/services/toc/toc.service.ts`) is a straight port of the old
  renderer parsing logic onto `fs/promises` directly (no more per-file IPC round trips
  through the generic file channels). `TocController` (`app/controllers/toc/`) exposes
  it as `IPC_TOC_PARSE` / `IPC_TOC_GET_ALL_TOCS`; the dead, never-called
  `parseMetaData`/`stripColorCode`/`stripTextureCode` public methods were dropped
  rather than ported (verified unused anywhere in the monorepo).
- `WarcraftController` gained `listAddons`/`getAddonFolder` (backed by `fs/promises` +
  the main-process `TocService`), replacing what used to be a chain of `FileService`
  IPC calls (`listDirectories`, `statFiles`, `readdir` per folder, `parse` per `.toc`
  file) driven from the renderer — that whole scan is now one IPC round trip per
  installation instead of one per file.
- Renderer `TocService` and `WarcraftService.listAddons`/`.getAddonFolder` now delegate
  to `TocApiService` / `WarcraftApiService` and kept their exact public signatures, so
  none of the ~15 call sites across `addon.service.ts`, `addon-install.service.ts`, the
  addon providers, and `wtf-explorer.component.ts` needed to change.
- `TocService.getTocForGameType2` stayed client-side, unmigrated on purpose: it's pure
  data transformation over already-parsed `Toc[]` with no filesystem or Node dependency,
  so it isn't "business logic coupled to Electron" in the sense this plan cares about —
  same rationale as keeping `TranslateService`-based display names client-side in Phase 2.

## Phase 4 — Addon Scan / Sync ✅ done

- ✅ **Fingerprinting.** `AddonFingerprintController` (`app/controllers/scan/`) + `AddonScanService`
  (`app/services/scan/`) own folder fingerprinting behind a single
  `IPC_ADDON_GET_SCAN_RESULTS` channel that takes the sources it should produce.
  `WowUpFolderScanner`/`CurseFolderScanner` now take their filesystem access as deps from a
  shared `FolderScanContext`, so one folder is walked once and each file read once however
  many fingerprints are wanted — the two per-source channels it replaced each did their own
  walk and their own reads. Fingerprint values are pinned by characterization tests in
  `addon-scan.service.spec.ts`. A scan now fingerprints inside `prepareScan` (below); the
  channel stays for the post-install fingerprint in `addon-install.service.ts`.
- ✅ **Scan/sync orchestration**, split around the addon providers, which stay in the
  renderer until Phase 5. `AddonSyncController` (`app/controllers/scan/`) +
  `AddonSyncService` (`app/services/addons/`) expose three channels:
  - `IPC_ADDON_SCAN_PREPARE` takes just an installation id (plus, for a rescan, the providers
    a scan can't find again). Main works out the folder path, the symlink preference and the
    flavor's fingerprint sources itself, lists the folders, flags git checkouts, leaves out
    the non-rescan providers' folders, and fingerprints the rest.
  - The renderer then runs each enabled provider's `scan()` to set `matchingAddon`.
  - `IPC_ADDON_SCAN_COMPLETE` turns matched folders into addons (`scan-assembly.ts`: TOC
    external ids, grouping, unmatched/load-on-demand folders). The non-rescan providers'
    addons are read from main's own store at this point, and for a rescan main keeps the
    user's settings and replaces the installation's saved addons in one step.
  - `IPC_ADDON_SYNC_APPLY` applies one provider's `getAll`/`getAllBatch` answer
    (`sync-results.ts`) to main's *saved* copy of each addon, with no await between read and
    write, so a stale renderer copy can't overwrite a newer save. An addon not saved yet (an
    install still running) is updated from the caller's copy and returned, but not saved. The
    renderer copies the result back onto its addon objects by id and raises `syncError$`.
- Addon storage moved out of `AddonController` into `AddonRepository`
  (`app/services/addons/addon-repository.ts`), shared by both controllers. Addon folder
  listing moved out of `WarcraftController` into `AddonFolderService`
  (`app/services/warcraft/`), so services never depend on a controller.
- Pure rules both sides need live in `src/common/addons/`: TOC selection
  (`getTocForGameType2`), external-id collection and per-provider id validation (the Curse,
  GitHub and Wago providers' `isValidAddonId` now read the same table; TukUI/WoWInterface in
  `wowup-lib` keep their own copy), `getLatestFile`, `getFileTargetVersions`.
- Still renderer-side on purpose: the per-installation rescan queue (it has to span the
  provider step), `scanUpdate$`/`syncError$`/`scanError$` RxJS events, and the migrations
  that need `provider.shouldMigrate`.

## Phase 5 — Install / Remove Pipeline ✅ done (providers still renderer-side)

- `AddonInstallController` (`app/controllers/`) + main `AddonInstallService`
  (`app/services/addons/`) expose two channels:
  - `IPC_ADDON_INSTALL_FILE` takes a downloaded zip and the addon. Main backs up the installed
    folders, unzips, copies the new folders into AddOns (restoring the backup if that fails), marks the
    addon installed (version, folders, game versions, author/zip title from the tocs), collects toc
    external ids, carries over the original addon's ids on a provider switch, saves it, drops Unknown
    addons left on the same folders, and deletes the zip and unzip folder. Backing up / installing
    progress comes back on `IPC_ADDON_INSTALL_PROGRESS`. Main works from its saved copy where it has
    one: the folders to back up come from it, and the user's settings (auto-update, notifications,
    channel) are read again just before the save, so a change made during the download or install is
    kept. The zip must sit in main's `downloads` folder, or main refuses it and deletes nothing.
  - `IPC_ADDON_ADD_EXTERNAL_ID` adds one provider id to a saved addon, so the renderer's hub id
    lookup doesn't write the whole record back.
  - `IPC_ADDON_REMOVE` deletes an addon's folders and record (main's saved copy wins over the
    caller's), plus its dependencies when asked.
- Split around the two steps that still need a provider: the **download** stays in the renderer,
  because a failed download is retried after the provider re-syncs the addon for a fresh url, and the
  **hub id lookup** after an install (a Hub HTTP call) runs in the renderer once main returns.
- Renderer `AddonInstallService` is now the install queue only (concurrency, `addonInstalled$` /
  `installError$`, `onUpdate`, analytics, download + retry, hub id) behind
  `AddonInstallApiService` (`src/app/services/api/`). `AddonService.removeAddon` keeps its
  signature and emits `addonRemoved$` / analytics for every addon main removed.
- `unzipFile` / `copyPath` moved out of `ipc-events.ts` into `app/file.utils.ts`, shared by the
  legacy file channels and the install service. The download itself stays on the legacy
  `IPC_DOWNLOAD_FILE_CHANNEL`.
- `addon-rules.ts` gained the WowUp Hub id rule (Phase 4 had left it out, so Hub addons lost their
  own id from `externalIds` and logged "Invalid provider id WowUpHub|…") and
  `reconcileExternalIds`; the install service's duplicate copy of the external-id logic is gone.

## Phase 5b — Addon Providers ✅ done

Done in three steps, each shippable on its own.

### Step 1 — main HTTP, registry, renderer stand-ins, the simple providers ✅

- [x] Main HTTP (`app/services/network/`): `HttpClient` on Electron's `net.fetch`, so requests keep
      going through Chromium's network stack (proxy, certificates) as they did from the renderer; it
      logs the same `[GET] url status ms` line the renderer's interceptor did. `HttpCircuitBreaker`
      ports the opossum wrapper (404s don't trip it, `EOPENBREAKER` when open), and
      `ProviderNetworkInterface` ports `GenericNetworkInterface` (default headers, 30 s cache).
- [x] `AddonProviderRegistry` (`app/services/addon-providers/`) runs Zip, RaiderIO, WowUpCompanion,
      the hub, TukUI and WowInterface. The hub requests carry the install id from main's
      preferences. `AddonProviderController` exposes `IPC_ADDON_PROVIDERS_INIT` (config in,
      provider flags out), `IPC_ADDON_PROVIDERS_CALL` (one whitelisted provider method; never
      rejects, a failure comes back serialized) and `IPC_ADDON_PROVIDERS_MATCH` (which providers
      claim a url or protocol link).
- [x] Config: main's build can't see which Angular environment file was picked (dev/prod,
      wago/ow), so the renderer sends the provider settings in `IPC_ADDON_PROVIDERS_INIT` during
      `loadProviders`. Temporary until main's build gets its own copy of the config.
- [x] Renderer: `AddonProviderFactory` keeps its public API but holds a `RemoteAddonProvider`
      stand-in for each moved provider, so `AddonService` and the components barely change. The
      synchronous checks can't wait on ipc and became async on the factory:
      `getAddonProviderForUri`, `getAddonProviderForProtocol` (both keep the providers' order across
      main and renderer) and `shouldMigrate`. The stand-in throws if one is called on it directly.
- [x] Errors: ipc keeps only an error's message, and callers branch on class and code, so main
      serializes them (`serializeProviderError`, also the errors inside `getAll`/`getAllBatch`
      results) and the renderer rebuilds `HttpErrorResponse`, `GenericProviderError`,
      `SourceRemovedAddonError` and the breaker's `code` (`reviveProviderError`).
- [x] wowup-lib-core used `window.URL` in the hub's featured list and protocol parsing and in
      TukUI's addon list; now plain `URL`, which works in both processes. Without it TukUI's
      `getAll` failed in main and reported every TukUI addon as removed from TukUI.
- [x] Removed from the renderer: the Zip, RaiderIO and Companion providers,
      `GenericNetworkInterface`, `mem-cache`.
- [x] The hub, TukUI and WowInterface providers moved out of wowup-lib-core into
      `app/services/addon-providers/` (with `NetworkInterface`), since main was their only user.
      The lib keeps the models, the `AddonProvider` base and the helpers both processes use. Their
      live-API tests became `*.live-test.ts`, run with `npm run test:main:live` and kept out of
      `npm run test:main`, which stays offline.

### Step 2 — the providers with tokens ✅

- [x] GitHub runs in main on `HttpClient`; it reads the personal access token from the sensitive
      store directly. `HttpError` now carries the response headers for its rate-limit check.
- [x] Curse runs in main. `CurseForgeClient` (`app/services/network/`) replaces curseforge-v2's
      `CFV2Client`, which runs on axios and so would skip the system proxy in main; it covers the 8
      endpoints the provider uses and, like the old client, returns http errors as results. Only the
      package's types and enums are still used.
- [x] Wago runs in main. It takes the ad page's token from `wago-handler.onToken`, watches the
      sensitive store for the access key (`onDidChange`), clears its token on `powerMonitor`
      resume, and reloads the ad view itself on a failed request, so the renderer's
      `UiMessageService` (`ad-frame-reload`) is gone. `AddonProviderRegistry.dispose` drops
      those listeners when the renderer re-inits or the window closes.
- [x] The renderer still sends the config (now also the Wago and CurseForge settings) in
      `IPC_ADDON_PROVIDERS_INIT`. Descriptors carry each provider's ad page
      (`getAdPageParams`).
- [x] Errors: the GitHub and install errors (`GitHubLimitError`, the GitHub fetch errors,
      `AssetMissingError`, `NoReleaseFoundError`, `TocNotFoundError`) moved to
      `src/common/errors/` so main can throw them; they cross ipc and are rebuilt like the others.
- [x] The renderer factory holds only stand-ins, in main's order; URL and protocol lookups ask main.

### Step 3 — scan and install join up in main ✅

- [x] A scan is one call, `IPC_ADDON_SCAN` (`AddonSyncService.scan`): main lists and fingerprints
      the folders, lets each enabled provider match what no provider before it claimed, and builds
      the addon list. The complete-scan channel is gone; prepare stays for the debug log's
      fingerprint dump.
- [x] The rescan queue (#1561) moved with it: one saving scan per installation at a time, callers
      meanwhile share the next one, `joinRunning` shares the running one (`getAddons` with
      nothing saved).
- [x] Main reads the user's on/off choice per provider from the preference store
      (`ADDON_PROVIDERS_KEY`, `AddonProviderRegistry.isEnabled`); the renderer still writes it.
- [x] Scan progress and provider failures reach the renderer as `IPC_ADDON_SCAN_EVENT`, once per
      scan however many callers share it, and become `scanUpdate$` / `scanError$` as before.
- [x] Install is one call, `IPC_ADDON_INSTALL` (`AddonInstaller`): main downloads the addon with
      the provider's auth, retries a failed download up to 3 times after re-syncing the addon for
      a fresh url, installs it, and looks up its hub id. The renderer keeps the queue (3 at a time,
      pending/progress states) and the analytics. The phases now include `downloading` and
      `retry`; a retry shows on the grids only, as before.
- [x] A failed download no longer leaves its partial zip in the downloads folder.
- [x] Removed: the renderer's `DownloadService` and main's `IPC_DOWNLOAD_FILE_CHANNEL` handler,
      `AddonScanApiService` and `AddonFingerprintController` (`IPC_ADDON_GET_SCAN_RESULTS`), the
      add-external-id channel, and the renderer install retry's re-sync hook.
- Left in the renderer: the sync orchestration. `syncAllClients` still calls each provider's
  `getAll` / `getAllBatch` through the stand-ins and hands main the answer (`applySync`), and
  search, install-from-url and dependency lookups still go through the stand-ins.

## Phase 6 — `ipc-events.ts` Cleanup ✅ done

- [x] Removed what nothing called: the `webview-log` / `webview-error` listeners, the
      `will-download` session hook (nothing ever registered a download with it), and the
      home dir, readdir, read-file-buffer, latest-dir-update-time, list-dir-recursive and
      zip-list-files channels with their `FileService` wrappers (plus `removeAll` /
      `removeAllSafe`).
- [x] `app/ipc-events.ts` is gone. Its handlers moved, channel names unchanged, into:
  - `FileSystemController`: `FileService`'s file access; the listing and stat logic lives in
    `FileSystemService` (`app/services/files/`), which `AddonFolderService` now shares
    instead of keeping its own copy;
  - `WindowController`: titlebar buttons, focus, zoom;
  - `AppController`: versions, locale, launch args, pending open urls (`app/pending-open-urls.ts`),
    login item, protocol client, badge, dialogs, shell, clipboard, base64, restart/quit, and
    the overwolf consent window;
  - `MenuController`: app menu and tray; `PushController`: push registration.
- [x] Every handler now registers through `ipcHandle`, so a recreated window replaces them
      instead of throwing on a second `ipcMain.handle`.
- Still registered outside a controller: the store channels (`app/stores.ts`), the updater
  (`app/app-updater.ts`), the wago token listener (`app/wago-handler.ts`) and the wago cmp
  close event.
- The renderer's remaining Node use (`path`, `process`, preload globals) is Phase 8.

## Phase 7 — Sync Orchestration ✅ done (Step 3 follow-ups optional)

Goal: one main call syncs every installation, the same way scan and install already are one
call each. Today the renderer drives it from `AddonService` (`addon.service.ts`):

- `syncAllClients` gets the installations, then runs `syncBatchProviders` and
  `syncStandardProviders`, toggling `syncing$` around both and emitting
  `addonAction$ { type: "sync" }` at the end.
- `syncBatchProviders`: for each enabled provider with `canBatchFetch`, read all its stored addons
  (`getAllForProviderAsync`), drop ignored ones, call `getAllBatch` once across all installations
  through the `RemoteAddonProvider` stand-in, then call `applySync` per installation for the
  errors and again for the results.
- `syncStandardProviders`: for each enabled provider without batch fetch, per installation, read
  that installation's non-ignored addons, call `getAll` with the provider's external ids, and
  `applySync` the answer. A throw becomes an `AddonSyncError` on `syncError$`. Afterwards it
  recomputes `anyUpdatesAvailable$`.
- `applySyncResults` turns the provider's errors into `AddonSyncFailure`s, calls
  `IPC_ADDON_SYNC_APPLY`, copies the result back onto the passed-in addons, and emits an
  `AddonSyncError` for each failure (named by `failureAddonNames`) and each `noFileAddons` entry.
- Callers: `AppComponent.onAutoUpdateInterval` (timer, then `processAutoUpdates`) and
  `MyAddonsComponent.onRefresh`. `syncClient` is only used by specs. Nothing stops the timer and a
  manual refresh from syncing at the same time.

So every provider call already runs in main; what is left is the loop, the storage reads it does
through the renderer's `AddonStorageService`, and the ~2 round trips per provider and
installation it costs.

### Step 1 — `AddonSyncService.syncAll` in main

Step 1 ✅ (main side only; the renderer doesn't call it until Step 2)

- [x] Added `syncAll()` to `AddonSyncService` (`app/services/addons/`): installations via
      `getInstallations`, addons via `AddonRepository`, providers via `getEnabledProviders()`
      split on `canBatchFetch` (the same user provider state the renderer factory applies).
      Batch first, then standard, each answer applied with `applySync` as before. A failing
      standard provider is reported per installation and the rest still run; a failing batch
      request is only logged, as the renderer did. Standard providers still hand `applySync`
      every non-ignored addon of the installation, as the renderer did.
- [x] A call while a sync runs shares it (`_activeSync`), which fixes the timer/refresh overlap
      once the renderer uses it.
- [x] Reported through `AddonSyncEvent` (`src/common/models/addon-scan.ts`): `start`,
      `syncError` (`AddonSyncErrorEvent`: `providerName`, `installationId?`, `addonName?`,
      `error?` serialized with `serializeProviderError`; no `error` means the provider returned
      no file) and `complete`, sent on `IPC_ADDON_SYNC_EVENT` from `registerControllers`.
- [x] `IPC_ADDON_SYNC_ALL` on `AddonSyncController`; resolves when the sync is done.
- [x] Specs in `addon-sync.service.spec.ts` (`syncAll`): standard per installation, batch once
      across installations, batch before standard, ignored addons and disabled providers
      skipped, a provider throwing, batch failure only logged, no-file addons reported,
      concurrent calls share one run, a later call starts a new run, uninitialized providers.

### Step 2 — renderer becomes a thin caller

Step 2 ✅

- [x] `AddonSyncApiService`: `syncAll()` and `onSyncEvent(listener)`.
- [x] `AddonService.syncAllClients` calls `syncAll()`. It still sets `syncing$` itself around the
      call and, once it resolves, emits `addonAction$ { type: "sync" }` and recomputes
      `anyUpdatesAvailable$`: the call resolves when the shared sync ends, so every caller gets
      the same ordering as before. The `onSyncEvent` handler only turns `syncError` into an
      `AddonSyncError` on `syncError$` (installation name from `WarcraftInstallationService`,
      inner error via `reviveProviderError`); `start` / `complete` are unused for now. Public
      signatures are unchanged, so no component changed.
- [x] Deleted `syncClient`, `syncBatchProviders`, `syncStandardProviders`, `syncProviderAddons`,
      `applySyncResults`, `getExternalIds`, `getExternalIdsForProvider`, and the factory's
      `getBatchAddonProviders` / `getStandardAddonProviders`. Their specs are replaced by the
      main-side `syncAll` specs; `addon.service.spec.ts` now covers the call and the events.
- [x] Dropped `IPC_ADDON_SYNC_APPLY` and `AddonSyncApiService.applySync`; the installer calls
      `syncService.applySync` directly.
- [x] Checked in the wago dev build (12 installations, real data), driven over CDP:
      Check Updates makes one `addons-sync-all` call, `start` → `complete` in ~240 ms, the
      button re-enables and the update count holds; a click plus two more calls at once give
      one run (3 invokes, 1 `start`, 1 `complete`); `syncError$` gets an `AddonSyncError` per
      failure with the installation's display name and the inner error rebuilt
      (`SourceRemovedAddonError`), `syncing$` goes false → true → false, no toast (as before,
      only GitHub errors toast); no `sync failed` in `main.log`. Not exercised live: a provider
      offline and ignored addons (covered by the `syncAll` specs).
- [x] Fixed a noise source seen while checking (it was the same before this phase): every sync
      reported ~31 `missing-on-provider` errors with no addon name from WowUpHub's batch answer.
      The batch sends every installation's ids, and the hub flags, per installation, each id it
      has no result for, including ids that installation doesn't have. `syncBatchProvider` now
      keeps only an installation's errors about its own addons, plus errors that name no addon,
      so a real missing addon is still flagged and reported.

### Step 3 — optional follow-ups

Done in Phase 9, Step 2.

- [ ] Move "any updates available" into main (a query over `AddonRepository`) so the renderer
      only listens; today `areAnyAddonsAvailableForUpdate` runs in the renderer after every
      install, remove, scan and sync.
- [ ] Consider moving `processAutoUpdates` behind the same call (sync then auto-update in main),
      leaving the timer and notifications in `AppComponent`.

Done when: a sync is one `IPC_ADDON_SYNC_ALL` call, the renderer holds no provider loop, and the
sync-error toasts, busy spinner and update badge behave as before (check manually: refresh with a
provider offline, an ignored addon, and the timer firing during a manual refresh).

## Phase 8 — Renderer Off Node (`contextIsolation` on) 🟡 done apart from Step 3's last checks

Goal: the renderer runs with `nodeIntegration: false` / `contextIsolation: true`, and everything it
needs from Electron or Node comes through one typed object the preload exposes with
`contextBridge`. After this the UI is an ordinary web page that talks to main over a bridge, which
is the precondition for swapping it.

Audit (renderer code under `src/`, specs excluded):

- Already bridged: every ipc call and listener goes through `window.wowup` (`app/preload.ts`):
  `rendererInvoke`, `rendererSend`, `rendererOn` / `onceRendererEvent` / `rendererOff`,
  `openExternal`, `openPath`. `ElectronService` and the `src/app/services/api/` wrappers sit on top.
- `path` (Node) in 9 files:
  - `wtf.service.ts`: about 20 joins and basenames for the WTF explorer and backups.
  - `wowup-addon.service.ts`: writes the `wowup_data_addon` files.
  - `wowup.service.ts`: the downloads, updater and `wtf_backups` folders, built from
    `window.userDataPath`.
  - `warcraft.service.ts`: `getAddonFolderPath`, which main already has in `AddonFolderService`.
  - `warcraft-installation.service.ts`: the executable path.
  - `addon.service.ts`: `installUnzippedDirectory` and `getFullInstallPath`.
  - `my-addons.component.ts`: `onShowFolder`.
  - `wow-client-options.component.ts`: `dirname` for "show in folder".
  - `src/common/warcraft/index.ts`: `normalizeInstallationPath`. This file is shared with main.
- `crypto`: only `getSha1Hash` in `string.utils.ts`, which nothing calls.
- `process` (Node global) in `ElectronService`: `isWin`, `isMac`, `isLinux`, `platform`, `isArm64`,
  `isPortable` (`PORTABLE_EXECUTABLE_DIR`), and `isElectron` (`window.process.type`).
- Preload globals that cannot cross `contextBridge` as they are:
  - `window.libs.handlebars`: compiles the data-addon templates in `wowup-addon.service.ts`.
  - `window.libs.autoLaunch`: a class the renderer `new`s for Linux start-with-system in
    `wowup.service.ts`.
  - `window.log`: the `electron-log/renderer` object, used by `src/main.ts`.
- Listener removal breaks under `contextBridge`. `rendererOff(channel, listener)` relies on the
  function the renderer passed being the one `ipcRenderer.on` got. Across the bridge each call
  gets a new proxy, so `off` silently removes nothing. Users: `app.component.ts` (zoom menu),
  `webview.component.ts`, both API services, and `ElectronService.off`. Listeners also receive
  the `IpcRendererEvent`. They should not, because its `sender` does not belong in the page.
- `electron` imports in `src/` are type-only (`IpcRendererEvent`, `OpenDialogOptions`, …) and are
  erased at build time. `minimist` and `protobufjs` are plain JS and fine in a web page.
- Build and tests: `angular.webpack.js` sets `target = "electron-renderer"`, so a Node import
  builds today. Karma runs the specs in Electron (`AngularElectron` launcher). Specs mock
  `window.wowup` in `tests/test-helpers.ts`.

Out of scope: `webSecurity: false`, `sandbox` and a channel allowlist in the preload are left for
later.

### Step 1 — no Node and no paths in renderer code (the switches stay as they are)

Step 1 ✅ (`nodeIntegration` is still on; nothing in `src/` needs it now)

Rule: the UI deals in ids and names. A path is something it may show or hand back untouched (a picked
`Wow.exe`, a notification icon); joining, splitting, comparing and opening paths is main's job. A first
version gave the renderer its own path helper instead (`src/common/paths.ts`); that is gone.

- [x] WTF explorer and backups: `WtfService` (`app/services/wtf/`) behind `WtfController`, addressed by
      installation id and backup file name; backup progress goes out on `IPC_WTF_BACKUP_PROGRESS`. The
      components call `WtfApiService`.
- [x] `wowup_data_addon`: `WowUpDataAddonService` (`app/services/addons/`) writes it by itself after a
      sync, an install or a removal. The renderer has no part in it; `WowUpAddonService` is gone.
- [x] Installation discovery: `InstallationDiscoveryService` (`app/services/warcraft/`) reads Battle.net's
      product.db, adds missing clients and records game versions. The renderer asks for an import or a
      refresh and puts translated names on the answer.
- [x] AddOns folders: `InstalledAddonsService` lists addons and their tocs by installation id (the
      explorer, `backfillAddon`) and opens an addon's folder, bare folder names only.
- [x] Opening folders: `IPC_SHOW_APP_FOLDER` takes `"logs"` or `"config"`, and
      `IPC_WARCRAFT_INSTALLATIONS_SHOW_FOLDER` an installation id.
- [x] The downloads folder is created and emptied by main, once per app start
      (`app/services/download/downloads-folder.ts`). The renderer did it on every page load.
- [x] Linux start-with-system moved into main's `set-login-item-settings` handler
      (`app/services/login-item.ts`). The renderer sends the same settings on every platform.
- [x] Removed: the generic fs channels and `FileSystemController`, `show-directory`,
      `show-item-in-folder`, the toc channels, `window.libs`, `window.userDataPath`, `window.logPath`,
      `window.wowup.openPath`. `FileService` only resolves notification icons.
- [x] `ElectronService`: platform from `window.platform`, portable from the new `window.isPortable`,
      `isElectron` checks for `window.wowup`.
- [x] Guard in `.eslintrc.js`: `@typescript-eslint/no-restricted-imports` over `src/**` (specs and
      `src/app/tests` excepted) for Node built-ins and `node:*`; `electron` allows only `import type`.
- [x] Checked in the wago dev build on a throwaway profile and a fake client: import with game version,
      addon and toc lookups, backfill, data addon after a refresh, backup, restore and delete, opening the
      logs and an addon folder, downloads cleanup. Not checked live: Linux autostart, macOS, the
      Overwolf flavor.

### Step 2 — a bridge that survives `contextIsolation`

Step 2 ✅ (the switches are still as they were)

- [x] `app/ipc-bridge.ts`: `rendererOn` and `rendererOnce` drop the ipc event and return the unsubscribe.
      `rendererOff` and the duplicate `onRendererEvent` are gone.
- [x] `ElectronService.on` returns the unsubscribe and replaces `off` and `onRendererEvent`; every caller
      uses it. The titlebar's fullscreen listeners and the options page's zoom listener were never removed
      before; now they are.
- [x] `app/preload.ts` builds one `PreloadGlobals` object and exposes it with `contextBridge` when
      `process.contextIsolated` is set, else by assigning to `window` (`contextBridge` throws without
      isolation). `log` is four plain functions. The `window.opener === null` guard stays.
- [x] `src/app/utils/log.utils.ts`: the page's `console` overrides send an error as its stack, and fall back
      to text for values the bridge can't copy, so logging can't throw.
- [x] `src/common/wowup.d.ts` types the bridge without `electron`; the stale channel unions are deleted.
- [x] `win-ca` is gone from the preload: it only patches Node's TLS, and all HTTP runs in main, which
      loads it itself.
- [x] Checked in the wago dev build, as is and with Step 3's settings applied temporarily (see there): sync
      events, unsubscribing one of two listeners, once, window events, a rejected invoke, and logs reaching
      main with stacks.

### Step 3 — flip the switches

Step 3 ✅ apart from the checks left at the end

- [x] `app/main.ts`: `nodeIntegration: false`, `contextIsolation: true`, `sandbox: false` for the main window.
      Without the last one Electron sandboxes the window and the preload can't load `electron-log`.
      The preload's fallback for a window without isolation is gone.
- [x] `angular.webpack.js`: `target = "web"`, so a Node import fails the build instead of shipping. The
      target is also part of Angular's cache name: a cache from the old target resolves `uuid` to its Node
      entry and fails the build on `node:crypto`.
- [x] Specs run without Node too (`src/karma.conf.js`, still in Electron). `locales.spec.ts` imports the
      locale files instead of reading them. An error Node mode had hidden showed a mock without
      `bundleUpdate$` in `app.component.spec.ts`.
- [x] Checked in both flavors' dev builds on throwaway profiles and a fake client: startup, scan, sync,
      install with progress, remove, WTF backup and restore, zoom, deep links, every
      options section (Overwolf), the wago ads view and the Overwolf `owadview`. A production wago build
      loading from disk: startup, sync events, renderer logs reaching main with stacks.
- [x] Update prompts, in a production wago build with the updater events fired from main: the footer states
      and progress, the install prompt (can't be dismissed, calls `quitAndInstall`), the unsupported-OS
      message, and the bundle prompt: later, asked again after a reload, overdue, revoked, and a real restart
      into a new process. The download and the installer itself weren't run.
- [x] Start minimized (`--hidden`) in both flavors' production builds on Windows: no window shows, syncs still
      run, and the tray icon or a second launch brings the window up.
- [x] Consent, in the same builds. First-run dialog: declining is saved. Wago window: runs before the ad
      loads, shows as a modal once the consent tool is up, closes when its page asks, and opens again from
      the options. Overwolf window: opens from the first-run dialog and the options page (with
      `isCMPRequired` forced on). The consent forms themselves weren't filled in: this region gets none
      from wago.
- [ ] Not checked: macOS, Linux (start with system), the native zoom menu, a consent form in a GDPR region.

Done when: the main window runs with `nodeIntegration: false` / `contextIsolation: true`, the
renderer builds as `target: "web"`, lint blocks Node imports in `src/app`, and the manual check
passes in both flavors.

## Phase 9 — Addon Logic Out of `AddonService` ✅

Goal: what gets installed, updated, migrated or dropped is decided in main. `AddonService`
(`src/app/services/addons/addon.service.ts`, about 1,400 lines) keeps observables, translated text and
analytics, and the renderer no longer writes whole addons to the store. Start once Phases 7 and 8 are merged.

Audit (what the renderer still decides):

- **Install queue** (`addon-install.service.ts`): three at a time, held in the page. A reload forgets
  what is queued and running, though main finishes the installs it already has.
- **Dependencies**: `installDependencies`, `resolveDependencies` and `findDependency` pick what to install,
  with an in-page set that stops two installs pulling in the same one. `getDependencyDetails` repeats the
  rules for the detail dialog.
- **Building an addon** from a search result: `createAddon`, used by install, dependencies, import and
  `setProvider`.
- **Updates**: `processAutoUpdates`, `findGameVersionMismatches`, and `areAnyAddonsAvailableForUpdate` after
  every install, remove, scan event and sync.
- **Upkeep**: `setProvider`; `migrateDeep` (from `HomeComponent`, once per app version); `backfillAddons`
  (from `MyAddonsComponent`, each time the page is created); `reconcileOrphanAddons` (each time the
  installations list is sent); `setInstallationAutoUpdate`.
- **Storage**: `saveAddon` sends the page's whole copy of an addon. The ignore, auto-update, notification and
  channel settings all use it, so a row loaded before a sync can overwrite what the sync saved.
- **Unused**: `handleLegacyInstallations` (nothing ever emits `legacyInstallationSrc$`), `hasUpdatesAvailable`,
  `getProviderAddons`, and `AddonStorageService`'s `replaceAllForInstallation` and remove methods.

Main already has the pieces to build on: `AddonInstaller` (one addon), `AddonInstallService` (files, removal),
`AddonSyncService`, `AddonRepository`, the provider registry and `InstallationDiscoveryService`.

### Step 1 — the install queue and dependencies ✅

- [x] `src/common/addons/create-addon.ts`: `createAddon` as a pure function that takes the new id. Move the
      dependency matching rules next to it, so the install and the detail dialog share one copy.
- [x] `AddonInstallQueue` (`app/services/addons/`) wraps `AddonInstaller`: three at a time, each addon followed
      by its missing required dependencies. Dependencies are queued only after their parent has released its
      slot, or parents waiting on dependencies would block the queue.
- [x] `IPC_ADDON_INSTALL` goes through the queue and still resolves only when the dependencies are done. A
      failed dependency is logged and never fails its parent.
- [x] One `IPC_ADDON_INSTALL_EVENT` replaces `IPC_ADDON_INSTALL_PROGRESS`: pending, phases, complete, error,
      removed addons, and dependency progress. It carries the addon, not just its id, because main now starts
      installs the page never asked for.
- [x] A query for what is queued and running, read on page load, so a reload shows installs in progress.
- [x] `AddonInstallService` (renderer) only turns events into `addonInstalled$`, `dependencyInstall$`,
      `installing$`, `installError$` and analytics. It keeps copying the saved result onto the addon object
      the caller passed in, since the grid rows hold that object.
- [x] `getDependencyDetails` becomes a main call.
- [x] Specs: move the queue and dependency specs to main (cycle, shared dependency, same folder claimed
      twice, partial failure) and add one for the slot rule above.

Decided: a failed install keeps its row, as today. `installBaseAddon` (imports), dependencies and
`setProvider` save the addon before installing it, so a failure leaves a row to retry from. An install from
search saves only on success, and stays that way.

- [x] Main does those early saves when it queues the addon. Spec: a failed import, dependency and provider
      change each leave the new addon saved without an installed version, and installing that row again works.

As built:

- `AddonDependencies` (`app/services/addons/addon-dependencies.ts`) looks dependencies up, for the queue and the
  detail dialog. The matching rules are in `create-addon.ts`.
- There is one queue for the whole app: a recreated window connects its services to it (`AddonInstallQueue.connect`),
  and installs use the last providers built, since a new window has none until its page sends the config.
- Asking for the same version of an addon that is already queued shares that install. A reloaded page would
  otherwise auto-update what main is still installing.
- `IPC_ADDON_INSTALL_STATUS` returns the last event of each queued or running install.
- An addon without a download url, or whose provider or installation is gone, now fails like any other install, with an
  error event, instead of only rejecting.

Checked on Windows in both flavors (isolated profile, WowUp Hub and TukUI addons): dependencies, a shared dependency.
In one flavor only: Update All, a reload mid-install, a provider change and a failed one, a failed dependency and
retrying a failed row (Overwolf); import and the Get Addons button (Wago). Not checked: CurseForge's own dependency
lists (the dev build has no API key), and closing and reopening the window on macOS.

### Step 2 — updates (the two follow-ups left from Phase 7) ✅

- [x] Move the update rules in `src/app/utils/addon.utils.ts` (`needsUpdate`, the game version checks) to
      `src/common/addons/`. `AddonRepository` has its own copy of `needsUpdate`; keep one.
- [x] `AddonUpdateService` (`app/services/addons/`): `runAutoUpdates()` syncs (sharing a running sync),
      refreshes game versions, holds back mismatches, queues the rest, and returns `{ updated, skipped }`.
      Overlapping calls share one run.
- [x] `findGameVersionMismatches` becomes a main call; `UpdateCompatibilityService` keeps the dialog. The
      renderer still needs the refreshed installations, with their translated names.
- [x] Main sends the available-update counts, total and per installation, whenever the addon store changes
      (coalesced, so a 200-addon sync doesn't send 200). `anyUpdatesAvailable$`, the client selector and the
      app badge listen instead of querying.
- [x] `AppComponent` keeps the timer, the notifications and the `--quit` check.

As built:

- The rules are in `src/common/addons/update-rules.ts`; `addon.utils.ts` re-exports them for its callers.
- `AddonUpdateCounter` listens to the addon store's own change event, because the renderer still wrote to it
  through `stores.ts` then (until Step 4). It counts at most every 100 ms and sends only counts that changed.
- The refreshed installations are not sent back: after either call the renderer reads the saved ones again
  (`WarcraftInstallationService.reloadGameVersions`), so a rename made meanwhile isn't undone.
- `syncing$` follows main's sync events, since main now starts syncs itself. `IPC_ADDON_SYNC_STATUS` is for a page
  that loads while one runs.
- Ipc events reach the page outside Angular's zone. The sync and count listeners go back into it, or the page only
  shows them at its next change detection.

Checked on Windows (isolated profile, a fake product.db): the startup run with held back updates (both flavors); a
reload mid-run, the mismatch dialog, a patched game, ignoring an addon (Overwolf). Not checked: the notifications, the
`--quit` exit, and the app badge, which Windows doesn't show.

### Step 3 — provider changes and upkeep ✅

- [x] `setProvider(addonId, externalId, providerName)` in main: look up, install, then drop the old record
      without touching its folders. The old addon must survive a failed lookup or install.
- [x] `AddonMaintenanceService` (`app/services/addons/`) for `migrateDeep` and the backfills. Main checks the
      migration version itself; `HomeComponent` makes one call and keeps its spinner. The backfill runs once
      per app start instead of on each visit to My Addons.
- [x] Orphan cleanup runs in main when an installation is removed, and once at startup. **It must do nothing
      when the installations list is empty or failed to load**; the renderer has that guard today, and without
      it every saved addon would be dropped.
- [x] `setInstallationAutoUpdate`: deleted instead of moved. Nothing called it, only commented-out code.
- [x] Delete `handleLegacyInstallations`, `legacyInstallationSrc$` and the other unused methods in the audit.

As built:

- `AddonProviderChanger` (`app/services/addons/`) changes the provider, one change per addon at a time. It installs
  through the queue and forgets the old addon only after the new one and its dependencies are in.
- `AddonMaintenanceService.runStartup` does orphans, migration and backfills, in that order, once per app start
  however often the page loads. Lookups and scans come first; their results are then applied to the addons as saved
  by then, so settings changed or updates installed meanwhile are kept.
- `HomeComponent` makes two calls: it first asks whether a migration is due, to pick the spinner's text.
- A migration that fails for one installation carries on with the others, and runs again on the next start.
- Removing an installation drops its addons right there, even for the last one. Only the startup cleanup has the
  empty list guard.
- `IPC_ADDONS_REMOVED_EVENT` tells the page about addons main forgot by itself. My Addons used to drop its last row
  for an addon that isn't in the list, which these events would have triggered.
- Also gone: the provider and toc channels only this code used (`IPC_ADDONS_GET_ALL_FOR_PROVIDER`,
  `IPC_WARCRAFT_GET_ADDON_TOCS`, `shouldMigrate` over ipc).

Checked on Windows with throwaway profiles: orphan cleanup, migration and backfill of an old profile, and removing an
installation (both flavors); a provider change, one whose lookup failed, and a reload mid-change (Overwolf); a change
whose download failed, and removing the last installation (Wago). Not checked: macOS, including a window reopened during
the upkeep, and Linux.

### Step 4 — narrow the storage access ✅

- [x] `updateAddonSettings(addonIds, { isIgnored, autoUpdateEnabled, autoUpdateNotificationsEnabled,
      channelType })`: main applies only those fields to the saved addon and returns the result. The four
      `saveAddon` calls in `MyAddonsComponent` use it, which removes the overwrite described above.
- [x] Delete `saveAddon`, and `IPC_ADDONS_SAVE_ALL`, `IPC_ADDONS_REPLACE_ALL_FOR_INSTALLATION` and
      `IPC_ADDONS_GET_ALL`, which nothing calls since Step 3. The generic
      `IPC_STORE_*` channels refuse the addon store.
- [x] `AddonStorageService` is left with reads; fold it into an `AddonApiService` in `src/app/services/api/`.

As built:

- `AddonRepository.updateSettings` changes any number of addons in one read and one write. It ignores fields that
  aren't settings or have the wrong type, and never brings back an addon that is no longer saved.
- My Addons puts the saved addons it gets back into the rows as they are by then, so a sync or a removal during the
  save isn't undone on screen.
- `IPC_STORE_GET_ALL` and `IPC_STORE_REMOVE_OBJECT` are deleted, nothing used them. The other two throw for any store
  but the preferences and the sensitive store.
- The page reads one saved addon through `IPC_ADDONS_GET_BY_ID`.

Checked on Windows with throwaway profiles, with real mouse clicks in the context menu (both flavors): ignoring, auto
update and the channel, from a row older than the saved addon; the closed channels. Ignoring several addons at once was
called directly (Overwolf). Not checked: the notifications checkbox (needs system notifications on), macOS and Linux.

### Out of scope

- Search, categories and featured addons: loops over the enabled providers whose errors become toasts.
- Import and export summaries (`AddonBrokerService`). Its installs move with Step 1; its comparison logic can
  follow later.
- Analytics stays in the renderer, driven by events.
- Restricting which channels the preload accepts, `webSecurity`, and sandboxing the main window: a hardening
  phase, easier once these channels are gone.

### Risks

- `registerControllers` runs per window. The queue and the "once per app start" work must not start again
  when a window is recreated (macOS), as with the downloads folder.
- Providers exist in main only after the renderer sends their config, so startup upkeep has to wait for that.
- Main's installs run while the page is reloading or hidden; nothing may depend on an event being received.

Order: Step 1 first, since Steps 2 and 3 install through the queue. Step 4 last, once nothing else saves
addons. Each step can ship as its own PR.

Done when: `AddonService` holds no install, update or migration decisions, and the renderer can't write a whole
addon. Check in both flavors: install with dependencies, a dependency shared by two installs, update all with
more than three addons, a reload mid-install, auto-update with a held back addon, changing provider (and a
failed change), import, removing an installation, and changing an addon's settings during a sync.
