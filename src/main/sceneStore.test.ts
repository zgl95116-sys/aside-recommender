import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SceneStore } from "./sceneStore";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "aside-scene-"));
}

describe("SceneStore", () => {
  let dir: string;
  beforeEach(() => { dir = tmpDir(); });

  it("creates default scenes.json with research and current-task scenes when file missing", () => {
    const store = new SceneStore(path.join(dir, "scenes.json"));
    const scenes = store.list();
    expect(scenes.map(s => s.id)).toEqual(["scene-ai-frontier", "scene-current-task"]);
    expect(scenes.find(s => s.id === "scene-ai-frontier")?.name).toBe("AI frontier");
    expect(scenes.find(s => s.id === "scene-current-task")?.name).toBe("Current task helper");
    expect(scenes.every(s => s.enabled)).toBe(true);
  });

  it("loads existing scenes file and appends missing built-in scenes", () => {
    const file = path.join(dir, "scenes.json");
    fs.writeFileSync(file, JSON.stringify([{
      id: "scene-x", name: "X", prompt: "p", enabled: false,
      throttleMinutes: 30, dailyCap: 10,
    }]));
    const store = new SceneStore(file);
    const scenes = store.list();
    expect(scenes[0].name).toBe("X");
    expect(scenes.map(s => s.id)).toEqual(["scene-x", "scene-ai-frontier", "scene-current-task"]);
    const persisted = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(persisted.map((s: { id: string }) => s.id)).toEqual(["scene-x", "scene-ai-frontier", "scene-current-task"]);
  });

  it("upsert + delete persist to disk", () => {
    const file = path.join(dir, "scenes.json");
    const store = new SceneStore(file);
    const created = store.upsert({ name: "新场景", prompt: "test", enabled: true, throttleMinutes: 15, dailyCap: 24 });
    expect(created.id).toMatch(/scene-/);
    const reloaded = new SceneStore(file);
    expect(reloaded.list().some(s => s.id === created.id)).toBe(true);
    store.delete(created.id);
    expect(store.list().some(s => s.id === created.id)).toBe(false);
  });

  it("upsert with existing id updates in place", () => {
    const file = path.join(dir, "scenes.json");
    const store = new SceneStore(file);
    const created = store.upsert({ name: "first", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 });
    const updated = store.upsert({ id: created.id, name: "renamed", prompt: "p2", enabled: false, throttleMinutes: 30, dailyCap: 10 });
    expect(updated.id).toBe(created.id);
    const list = store.list();
    expect(list.filter(s => s.id === created.id)).toHaveLength(1);
    expect(list.find(s => s.id === created.id)?.name).toBe("renamed");
  });

  it("upsert treats empty-string id as missing and generates a new one", () => {
    const file = path.join(dir, "scenes.json");
    const store = new SceneStore(file);
    const a = store.upsert({ id: "", name: "a", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 });
    const b = store.upsert({ id: "", name: "b", prompt: "p", enabled: true, throttleMinutes: 15, dailyCap: 24 });
    expect(a.id).toMatch(/^scene-/);
    expect(b.id).toMatch(/^scene-/);
    expect(a.id).not.toBe(b.id);
  });

  it("does not resurrect a deleted default scene on reload", () => {
    const file = path.join(dir, "scenes.json");
    const store = new SceneStore(file);
    store.delete("scene-current-task");
    expect(store.list().some(s => s.id === "scene-current-task")).toBe(false);
    // A fresh store reading the same file must respect the tombstone.
    const reloaded = new SceneStore(file);
    expect(reloaded.list().some(s => s.id === "scene-current-task")).toBe(false);
  });

  it("re-adding a deleted default scene via upsert clears its tombstone", () => {
    const file = path.join(dir, "scenes.json");
    const store = new SceneStore(file);
    store.delete("scene-current-task");
    store.upsert({
      id: "scene-current-task", name: "Current task helper", prompt: "p",
      enabled: true, throttleMinutes: 10, dailyCap: 24,
    });
    const reloaded = new SceneStore(file);
    expect(reloaded.list().some(s => s.id === "scene-current-task")).toBe(true);
  });
});
