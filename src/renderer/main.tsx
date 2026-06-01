import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// Browser-mock mode: when not running inside Electron preload provides
// window.aside; in plain Chromium it's absent. ?mock=1 installs a stub so we
// can dev/visually-QA animations without the full app.
if (!(window as any).aside) {
  const url = new URL(window.location.href);
  if (url.searchParams.get("mock") === "1") {
    const { installAsideMock } = await import("./mockAside");
    installAsideMock();
  }
}

createRoot(document.getElementById("root")!).render(<App />);
