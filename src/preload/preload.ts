import { contextBridge, ipcRenderer } from "electron";
import type { AsideAPI } from "../shared/ipc";

const api: AsideAPI = {
  listScenes: () => ipcRenderer.invoke("scenes:list"),
  readGoals: () => ipcRenderer.invoke("goals:read"),
  history: (limit) => ipcRenderer.invoke("cards:history", limit),
  status: () => ipcRenderer.invoke("status:get"),
  upsertScene: (s) => ipcRenderer.invoke("scenes:upsert", s),
  deleteScene: (id) => ipcRenderer.invoke("scenes:delete", id),
  writeGoals: (c) => ipcRenderer.invoke("goals:write", c),
  openCard: (id) => ipcRenderer.invoke("cards:open", id),
  dislikeCard: (id, reason) => ipcRenderer.invoke("cards:dislike", id, reason),
  runNow: (sceneId) => ipcRenderer.invoke("pipeline:runNow", sceneId),
  setWindowBounds: (w, h) => ipcRenderer.invoke("window:setBounds", w, h),
  setStashed: (stashed) => ipcRenderer.invoke("window:setStashed", stashed),
  onCard: (cb) => {
    const listener = (_: any, c: any) => cb(c);
    ipcRenderer.on("card:new", listener);
    return () => ipcRenderer.removeListener("card:new", listener);
  },
  onStatus: (cb) => {
    const listener = (_: any, s: any) => cb(s);
    ipcRenderer.on("status:update", listener);
    return () => ipcRenderer.removeListener("status:update", listener);
  },
};
contextBridge.exposeInMainWorld("aside", api);
