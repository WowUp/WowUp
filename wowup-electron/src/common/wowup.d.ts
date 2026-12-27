import type { IpcRendererEvent, OpenExternalOptions } from "electron";

// Events that can be sent from main to renderer
declare type MainChannels =
  | "app-update-check-start"
  | "app-update-check-end"
  | "app-update-downloaded"
  | "app-update-not-available"
  | "app-update-start-download"
  | "app-update-state"
  | "bundle-update-ready"
  | "blur"
  | "custom-protocol-received"
  | "focus"
  | "power-monitor-lock"
  | "power-monitor-resume"
  | "power-monitor-suspend"
  | "power-monitor-unlock"
  | "push-notification"
  | "request-install-from-url"
  | "window-maximized"
  | "window-minimized"
  | "window-unmaximized"
  | "window-resume"
  | "zoom-changed";

// Events that can be sent from renderer to main
declare type RendererChannels =
  | "addons-get-all"
  | "addons-get-all-for-installation"
  | "addons-get-all-for-provider"
  | "addons-get-auto-update-enabled"
  | "addons-get-available-for-update"
  | "addons-get-by-external-id"
  | "addons-get-by-external-ids"
  | "addons-save-all"
  | "app-install-update"
  | "app-update-check-for-update"
  | "app-update-install"
  | "app-update-start-download"
  | "base64-decode"
  | "base64-encode"
  | "clipboard-read-text"
  | "close-window"
  | "create-app-menu"
  | "create-tray-menu"
  | "addons-get-scan-results"
  | "focus-window"
  | "get-app-version"
  | "get-asset-file-path"
  | "get-focus"
  | "get-launch-args"
  | "get-locale"
  | "get-login-item-settings"
  | "get-pending-open-urls"
  | "get-shell-version"
  | "get-zoom-factor"
  | "is-default-protocol-client"
  | "leave-full-screen"
  | "maximize-window"
  | "minimize-window"
  | "ow-is-cmp-required"
  | "ow-open-cmp"
  | "push-init"
  | "push-register"
  | "push-subscribe"
  | "push-unregister"
  | "quit-app"
  | "remove-as-default-protocol-client"
  | "restart-app"
  | "set-as-default-protocol-client"
  | "set-login-item-settings"
  | "set-release-channel"
  | "set-zoom-factor"
  | "set-zoom-limits"
  | "show-open-dialog"
  | "store-get-all"
  | "store-get-object"
  | "store-remove-object"
  | "store-set-object"
  | "system-preferences-get-user-default"
  | "update-app-badge"
  | "wago-ads-disable"
  | "wago-ads-load"
  | "wago-ads-open-dev-tools"
  | "wago-ads-reload"
  | "wago-ads-resurface-cmp"
  | "wago-ads-set-bounds"
  | "wago-ads-show-cmp";

declare global {
  interface Window {
    log;
    baseBgColor: string;
    platform: string;
    installId: string;
    isPortable: boolean;
    wowup: {
      onRendererEvent: (channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void) => void;
      onceRendererEvent: (channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void) => void;
      rendererSend: (channel: string, ...args: any[]) => void;
      rendererInvoke: (channel: string, ...args: any[]) => Promise<any>;
      rendererOff: (channel: string, listener: (...args: any[]) => void) => void;
      rendererOn: (channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void) => void;
      openExternal: (url: string, options?: OpenExternalOptions) => Promise<void>;
    };
  }
}
