import type { BrowserWindow } from "electron";

/**
 * Send an IPC message to a window's renderer, safely.
 *
 * Optional chaining alone (`win?.webContents.send(...)`) only guards a null
 * reference. After a BrowserWindow is destroyed — e.g. the overlay is closed
 * while the app keeps running on macOS — `win` is still a non-null handle, but
 * touching `.webContents` throws "Object has been destroyed". Timers like the
 * 60s status refresh then crash the main process. Guard on isDestroyed().
 */
export function sendToWindow(win: BrowserWindow | null, channel: string, payload?: unknown): void {
  if (!win || win.isDestroyed()) return;
  win.webContents.send(channel, payload);
}
