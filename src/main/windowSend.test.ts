import { describe, it, expect, vi } from "vitest";
import { sendToWindow } from "./windowSend";

// Minimal stand-in for an Electron BrowserWindow. A *destroyed* window models
// real Electron behaviour: touching `.webContents` throws
// "Object has been destroyed", so the getter here throws when destroyed.
function fakeWindow(destroyed: boolean, send = vi.fn()) {
  return {
    isDestroyed: () => destroyed,
    get webContents() {
      if (destroyed) throw new TypeError("Object has been destroyed");
      return { send };
    },
  } as unknown as import("electron").BrowserWindow;
}

describe("sendToWindow", () => {
  it("forwards channel + payload to a live window's renderer", () => {
    const send = vi.fn();
    const win = fakeWindow(false, send);
    sendToWindow(win, "status:update", { ok: true });
    expect(send).toHaveBeenCalledWith("status:update", { ok: true });
  });

  it("does not throw or send when the window is destroyed", () => {
    // Reproduces the reported crash: a 60s timer fires broadcastStatus after
    // the overlay window was closed (macOS keeps the app alive), so the handle
    // is non-null but destroyed.
    const win = fakeWindow(true);
    expect(() => sendToWindow(win, "status:update", {})).not.toThrow();
  });

  it("is a no-op when the window is null", () => {
    expect(() => sendToWindow(null, "card:new", {})).not.toThrow();
  });
});
