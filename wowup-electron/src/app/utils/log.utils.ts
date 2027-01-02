import type { WowUpLog } from "../../common/wowup";

/**
 * Log through the preload. An error is sent as its stack, because crossing the bridge replaces the stack, and values
 * the bridge can't copy are sent as text instead of making the log call throw.
 */
export function writeLog(write: WowUpLog["info"], args: unknown[]): void {
  const values = args.map((arg) => (arg instanceof Error ? (arg.stack ?? String(arg)) : arg));
  try {
    write(...values);
  } catch {
    write(...values.map((value) => (typeof value === "string" ? value : String(value))));
  }
}
