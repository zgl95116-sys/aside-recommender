import fs from "node:fs";
import { atomicWriteFileSync } from "./atomicWrite";
import path from "node:path";
import type { Scene } from "@shared/types";
import { randomUUID } from "node:crypto";

const DEFAULT_SCENES: Scene[] = [
  {
    id: "scene-ai-frontier",
    name: "AI frontier",
    prompt: "Find one recent, concrete AI update that connects to the user's current screen context: model releases, product moves, agent tooling, multimodal systems, on-device AI, useful open-source projects, or high-signal research. Prefer practical resources the user can inspect now. Do not over-index on eval/benchmark content unless the current context is explicitly about evaluation.",
    enabled: true,
    throttleMinutes: 15,
    dailyCap: 24,
  },
  {
    id: "scene-current-task",
    name: "Current task helper",
    prompt: "When the screen shows a concrete workflow (local app debugging, writing a document, preparing a release, editing a form, reviewing a pull request, planning an event, or coordinating a project), produce one card that helps finish the task. Do not recommend external news, papers, or projects. The card must include at least 3 actionable checks and 1 easy-to-miss risk. Prefer a specific URL visible in the summary, such as a localhost page, file URL, document, issue, PR, calendar item, or project page. If there is no useful entry point and only generic advice is possible, return no recommendation.",
    enabled: true,
    throttleMinutes: 10,
    dailyCap: 24,
  },
];

export class SceneStore {
  private scenes: Scene[] = [];
  private lastMtimeMs = 0;
  // Default scenes the user explicitly deleted. Without this, every reload
  // re-adds them via mergeMissingDefaultScenes and they "come back from the
  // dead", which is exactly the behavior users complain about.
  private deletedDefaults = new Set<string>();
  private tombstoneFile: string;
  constructor(private file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.tombstoneFile = file.replace(/\.json$/, "") + ".deleted.json";
    this.loadTombstones();
    if (!fs.existsSync(file)) {
      this.scenes = DEFAULT_SCENES.filter(s => !this.deletedDefaults.has(s.id)).map(s => ({ ...s }));
      this.persist();
    } else {
      this.reloadFromDisk();
    }
  }
  private loadTombstones() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.tombstoneFile, "utf8"));
      if (Array.isArray(raw)) this.deletedDefaults = new Set(raw.filter(x => typeof x === "string"));
    } catch { /* no tombstone file yet */ }
  }
  private persistTombstones() {
    try { atomicWriteFileSync(this.tombstoneFile, JSON.stringify([...this.deletedDefaults])); } catch {}
  }
  private reloadFromDisk() {
    try {
      this.scenes = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (this.mergeMissingDefaultScenes()) this.persist();
      this.lastMtimeMs = fs.statSync(this.file).mtimeMs;
    } catch {
      try { fs.renameSync(this.file, this.file + ".bak"); } catch {}
      this.scenes = DEFAULT_SCENES.map(s => ({ ...s }));
      this.persist();
    }
  }
  private refreshIfChanged() {
    try {
      const m = fs.statSync(this.file).mtimeMs;
      if (m > this.lastMtimeMs) this.reloadFromDisk();
    } catch { /* file just disappeared; keep in-memory */ }
  }
  list(): Scene[] { this.refreshIfChanged(); return [...this.scenes]; }
  upsert(input: Omit<Scene, "id"> & { id?: string }): Scene {
    this.refreshIfChanged();
    const id = input.id || `scene-${randomUUID().slice(0, 8)}`;
    const next = { ...input, id } as Scene;
    // Re-adding a previously deleted default clears its tombstone so it sticks.
    if (this.deletedDefaults.delete(id)) this.persistTombstones();
    const i = this.scenes.findIndex(s => s.id === id);
    if (i >= 0) this.scenes[i] = next; else this.scenes.push(next);
    this.persist();
    return next;
  }
  delete(id: string) {
    this.refreshIfChanged();
    this.scenes = this.scenes.filter(s => s.id !== id);
    // Tombstone deleted defaults so they aren't auto-restored on next reload.
    if (DEFAULT_SCENES.some(s => s.id === id) && !this.deletedDefaults.has(id)) {
      this.deletedDefaults.add(id);
      this.persistTombstones();
    }
    this.persist();
  }
  private mergeMissingDefaultScenes(): boolean {
    const existingIds = new Set(this.scenes.map(s => s.id));
    const missing = DEFAULT_SCENES.filter(s => !existingIds.has(s.id) && !this.deletedDefaults.has(s.id));
    if (missing.length === 0) return false;
    this.scenes = [...this.scenes, ...missing.map(s => ({ ...s }))];
    return true;
  }
  private persist() {
    atomicWriteFileSync(this.file, JSON.stringify(this.scenes, null, 2));
    try { this.lastMtimeMs = fs.statSync(this.file).mtimeMs; } catch {}
  }
}
