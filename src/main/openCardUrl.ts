import { fileURLToPath } from "node:url";

export type CardOpenAction =
  | { kind: "external"; target: string }
  | { kind: "reveal"; target: string }
  | { kind: "none" };

// Card URLs come from agent output, which can be influenced by whatever is on
// screen. Never hand a file:// URL to shell.openExternal (it may launch an
// executable); reveal it in the file manager instead.
export function resolveCardOpenAction(url: string): CardOpenAction {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { kind: "none" };
  }
  if (u.protocol === "http:" || u.protocol === "https:") return { kind: "external", target: url };
  if (u.protocol === "file:") {
    try {
      return { kind: "reveal", target: fileURLToPath(u) };
    } catch {
      return { kind: "none" };
    }
  }
  return { kind: "none" };
}
