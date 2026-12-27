/** Removes the listener it was returned for */
export type Unsubscribe = () => void;

export interface WowUpIpcBridge {
  /** Listen to a channel main sends on; the listener gets the sent arguments, not the ipc event */
  rendererOn: (channel: string, listener: (...args: any[]) => void) => Unsubscribe;
  rendererOnce: (channel: string, listener: (...args: any[]) => void) => Unsubscribe;
  rendererSend: (channel: string, ...args: any[]) => void;
  rendererInvoke: (channel: string, ...args: any[]) => Promise<any>;
}

export interface WowUpBridge extends WowUpIpcBridge {
  openExternal: (url: string) => Promise<void>;
}

export interface WowUpLog {
  debug: (...args: any[]) => void;
  info: (...args: any[]) => void;
  warn: (...args: any[]) => void;
  error: (...args: any[]) => void;
}

/** What the preload (`app/preload.ts`) exposes to the page */
export interface PreloadGlobals {
  log: WowUpLog;
  baseBgColor: string;
  platform: string;
  installId: string;
  isPortable: boolean;
  wowup: WowUpBridge;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-interface
  interface Window extends PreloadGlobals {}
}
