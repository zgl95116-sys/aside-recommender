import { app, BrowserWindow, ipcMain, screen, shell } from "electron";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { loadDotEnv } from "./env";
import { SceneStore } from "./sceneStore";
import { GoalsStore } from "./goalsStore";
import { FeedbackStore } from "./feedbackStore";
import { CardStore } from "./cardStore";
import { EventStore } from "./eventStore";
import { ChronicleWatcher, isLiveSummaryFile, latestSummaryStatus, pickNewest, pickSince } from "./chronicleWatcher";
import { Pipeline } from "./pipeline";
import { runCodex } from "./recommender";
import { inferReasonCode } from "./inferReasonCode";
import { distillChatClaims, distillClaims, mergeClaims, shouldDistill, shouldDistillChat } from "./distillClaims";
import { gate } from "./gate";
import { extractNow } from "./nowContext";
import { DailyTelemetryCounter, instrumentRunAgent } from "./dailyTelemetry";
import { computeMetrics } from "./metrics";
import { trimProfile } from "./contextLoader";
import { selectScenes } from "./metaSelector";
import { SummaryCursorStore } from "./summaryCursor";
import { PreferenceProfileStore } from "./preferenceProfile";
import { ClaimStore } from "./claimStore";
import type { PreferenceClaim } from "./preferenceClaims";
import { acquireFileLock, SummaryProcessingLocks } from "./processLock";
import { sendToWindow } from "./windowSend";
import { ChatStore } from "./chatStore";
import { ChatService } from "./chatService";
import { runCodexChat } from "./chatEngine";
import { buildChatContext } from "./chatContext";
import { resolveCardOpenAction } from "./openCardUrl";
import {
  asideDir, scenesPath, goalsPath, feedbackPath, cardsPath, eventsPath, logsDir,
  chronicleResourcesDir, memorySummaryPath, preferenceProfilePath, preferenceClaimsPath, windowStatePath, summaryCursorPath,
  runtimeLockPath, summaryLocksDir, chatsPath,
} from "./paths";
import { META_DEFAULT_MAX_FIRE, STASH_TRIGGER_W, STASH_TWEEN_MS, NEW_CARD_FLASH_MS } from "./config";

loadDotEnv();

// Persisted window state — bottom-right corner of the rail, in screen px.
// On launch we honor the user's last drag; on resize we keep this same
// bottom-right pixel stable so the rail doesn't dance around.
type WindowState = { brX: number; brY: number };
function loadWindowState(): WindowState | null {
  try { return JSON.parse(fs.readFileSync(windowStatePath(), "utf8")); }
  catch { return null; }
}
let saveTimer: NodeJS.Timeout | null = null;
function saveWindowState(s: WindowState) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(windowStatePath(), JSON.stringify(s)); } catch {}
  }, 300);
}
import type { Card, DislikeReasonCode, RecommenderStatus } from "../shared/types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mainWin: BrowserWindow | null = null;
function broadcastCard(card: Card) {
  sendToWindow(mainWin, "card:new", card);
  surfaceWindow();
}
function broadcastStatus(s: RecommenderStatus) { sendToWindow(mainWin, "status:update", s); }

function ensureDataDirs() {
  fs.mkdirSync(asideDir(), { recursive: true });
  fs.mkdirSync(logsDir(), { recursive: true });
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function acquireRuntimeLock(log: (line: string) => void): Promise<ReturnType<typeof acquireFileLock>> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const lock = acquireFileLock(runtimeLockPath(), "aside-main");
    if (lock) return lock;
    await sleep(250);
  }
  log("startup skipped: another Aside runtime already holds the process lock");
  return null;
}

function agentCommand(): string {
  return process.env.ASIDE_AGENT_BIN?.trim() || "codex";
}

function isAgentOnPath(): boolean {
  const cmd = agentCommand();
  if (cmd.includes("/") || cmd.startsWith(".")) {
    try { return fs.existsSync(cmd); } catch { return false; }
  }
  const PATH = process.env.PATH ?? "";
  for (const dir of PATH.split(":")) {
    try { if (fs.existsSync(path.join(dir, cmd))) return true; } catch {}
  }
  return false;
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const DEBUG_WINDOW = process.env.ASIDE_DEBUG_WINDOW === "1";
  // Compact-by-default: just the Rail. The window is fully draggable; the user
  // chooses its position. We anchor by the bottom-right corner of the rail so
  // when the renderer asks for a different size, the rail stays put.
  const width = DEBUG_WINDOW ? 1200 : 112;
  const height = DEBUG_WINDOW ? 700 : 560;
  const saved = !DEBUG_WINDOW ? loadWindowState() : null;
  // Default bottom-right anchor: 24px from the screen's bottom-right corner.
  const defaultBR = {
    x: workArea.x + workArea.width - 24,
    y: workArea.y + workArea.height - 24,
  };
  const br = saved ? { x: saved.brX, y: saved.brY } : defaultBR;
  const x = DEBUG_WINDOW
    ? Math.round(workArea.x + (workArea.width - width) / 2)
    : br.x - width;
  const y = DEBUG_WINDOW
    ? Math.round(workArea.y + (workArea.height - height) / 2)
    : br.y - height;
  mainWin = new BrowserWindow({
    width, height, x, y,
    frame: DEBUG_WINDOW ? true : false,
    transparent: DEBUG_WINDOW ? false : true,
    backgroundColor: DEBUG_WINDOW ? "#1a1a1e" : undefined,
    resizable: DEBUG_WINDOW ? true : false,
    skipTaskbar: DEBUG_WINDOW ? false : true,
    alwaysOnTop: true,
    title: "OpenAside",
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      // ESM preload requires sandbox:false (Electron 28+). Security is still
      // enforced by contextIsolation + nodeIntegration:false above.
      sandbox: false,
      devTools: true,
    },
  });
  try { mainWin.setAlwaysOnTop(true, "floating"); } catch {}
  mainWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Persist position whenever the user drags the window. Skip during the
  // stash-tween animation since that's not user intent.
  if (!DEBUG_WINDOW) {
    const persist = () => {
      if (isStashAnimating) return;
      if (!mainWin || mainWin.isDestroyed()) return;
      const b = mainWin.getBounds();
      saveWindowState({ brX: b.x + b.width, brY: b.y + b.height });
    };
    mainWin.on("move", persist);
    mainWin.on("moved", persist);
    mainWin.on("resize", persist);
  }
  if (DEBUG_WINDOW) {
    // Dock DevTools to the right of the same window so the user doesn't
    // have to hunt for a separate panel.
    mainWin.webContents.on("did-finish-load", () => {
      try { mainWin?.webContents.openDevTools({ mode: "right" }); } catch {}
    });
    // Also widen the window so DevTools + content both fit.
  }
  if (process.env.ELECTRON_RENDERER_URL) mainWin.loadURL(process.env.ELECTRON_RENDERER_URL);
  else mainWin.loadFile(path.join(__dirname, "../renderer/index.html"));
}

// Renderer-driven stash. The renderer owns the policy ("hide after 1.2s
// mouse-leave"); main owns the mechanics (tween x position). This avoids the
// previous polling controller fighting the renderer over window bounds.
// Tunables (STASH_TRIGGER_W, STASH_TWEEN_MS) live in ./config.
let isStashAnimating = false;
let stashedTargetX: number | null = null;
let unstashedTargetX: number | null = null;
// Generation token: incremented every time a new tween is requested. Inside
// step() we check the captured gen against the current one and bail if a
// newer tween has superseded us. Without this, rapid stash/unstash toggles
// produced two step-loops racing for setPosition.
let tweenGeneration = 0;

function tweenWindowX(targetX: number, durationMs = STASH_TWEEN_MS): Promise<void> {
  return new Promise<void>((resolve) => {
    if (!mainWin || mainWin.isDestroyed()) { resolve(); return; }
    const myGen = ++tweenGeneration;
    isStashAnimating = true;
    const b = mainWin.getBounds();
    const startX = b.x;
    const dx = targetX - startX;
    if (Math.abs(dx) < 1) {
      isStashAnimating = false;
      resolve();
      return;
    }
    const start = Date.now();
    const step = () => {
      if (!mainWin || mainWin.isDestroyed()) {
        if (myGen === tweenGeneration) isStashAnimating = false;
        resolve();
        return;
      }
      if (myGen !== tweenGeneration) {
        // Superseded by a newer tween — exit silently, do not touch flags.
        resolve();
        return;
      }
      const t = Math.min(1, (Date.now() - start) / durationMs);
      const e = 1 - Math.pow(1 - t, 4);
      const nx = Math.round(startX + dx * e);
      try { mainWin.setPosition(nx, b.y, false); } catch {}
      if (t < 1) setTimeout(step, 16);
      else {
        if (myGen === tweenGeneration) isStashAnimating = false;
        resolve();
      }
    };
    step();
  });
}

function surfaceWindow() {
  if (!mainWin || mainWin.isDestroyed()) return;
  try {
    mainWin.showInactive();
    mainWin.moveTop();
    // Don't steal focus, but draw attention via title-flash on the underlying
    // window manager. With frame:false this is a no-op on macOS — keep anyway.
    mainWin.flashFrame(true);
    setTimeout(() => { try { mainWin?.flashFrame(false); } catch {} }, NEW_CARD_FLASH_MS);
  } catch {}
}

app.whenReady().then(async () => {
  ensureDataDirs();
  const log = (line: string) => {
    const now = new Date().toISOString();
    const logFile = path.join(logsDir(), `recommender-${now.slice(0, 10)}.log`);
    fs.appendFileSync(logFile, `[${now}] ${line}\n`);
  };
  const runtimeLock = await acquireRuntimeLock(log);
  if (!runtimeLock) {
    app.quit();
    return;
  }
  app.once("will-quit", () => runtimeLock.release());

  const scenes = new SceneStore(scenesPath());
  const goals = new GoalsStore(goalsPath());
  const feedback = new FeedbackStore(feedbackPath());
  const cards = new CardStore(cardsPath());
  const summaryCursor = new SummaryCursorStore(summaryCursorPath());
  const summaryLocks = new SummaryProcessingLocks(summaryLocksDir());
  const preferenceProfile = new PreferenceProfileStore(preferenceProfilePath());
  const claimStore = new ClaimStore(preferenceClaimsPath());
  const events = new EventStore(eventsPath());
  const chatStore = new ChatStore(chatsPath());

  let lastRoundAt: string | null = null; let lastRoundOk: boolean | null = null;
  let lastRoundDurationSec: number | null = null;
  let lastRoundCostUsd: number | null = null;
  const dailyTelemetry = new DailyTelemetryCounter();
  // Hand this wrapped runAgent (not bare runCodex) to anything that spawns the
  // agent, so the panel's daily call/cost counters stay accurate.
  const runAgent = instrumentRunAgent(runCodex, dailyTelemetry);
  // Session-level circuit breaker with exponential backoff.
  // After N consecutive auth errors the backoff doubles: 5→10→20→30 min (cap).
  // Resets to 0 after a successful card delivery.
  let authBlockedUntilMs = 0;
  let consecutiveAuthErrors = 0;
  const AUTH_BASE_MS = 5 * 60_000;
  const AUTH_MAX_MS  = 30 * 60_000;
  const COLD_START_CATCHUP_MAX_AGE_MS = 20 * 60_000;
  function computeAuthBackoff(): number {
    return Math.min(AUTH_BASE_MS * Math.pow(2, consecutiveAuthErrors), AUTH_MAX_MS);
  }
  const buildStatus = (): RecommenderStatus => {
    const chronicleDir = chronicleResourcesDir();
    const latestSummary = latestSummaryStatus(chronicleDir);
    return {
      chronicleDirExists: fs.existsSync(chronicleDir),
      chronicleLatestSummaryFile: latestSummary.file,
      chronicleLatestSummaryMtime: latestSummary.mtime,
      chronicleLatestSummaryAgeSec: latestSummary.ageSec,
      chronicleSummaryFresh: latestSummary.fresh,
      agentBinaryExists: isAgentOnPath(),
      lastRoundAt, lastRoundOk,
      lastRoundDurationSec, lastRoundCostUsd,
      today: dailyTelemetry.snapshot(),
    };
  };
  const refreshStatus = () => broadcastStatus(buildStatus());
  const refreshPreferenceProfile = () => preferenceProfile.refresh({
    cards: cards.all(),
    feedback: feedback.all(),
    events: events.all(),
    chatTurns: chatStore.all(),
    chronicleDir: chronicleResourcesDir(),
  });
  refreshPreferenceProfile();

  // Phase 3 idle reflection: distill durable PROFILE claims from feedback
  // AND from chat follow-up questions. shouldDistill* throttle to >=6h apart
  // with enough new evidence, so calling this often is cheap. Fire-and-forget;
  // never blocks the UI or a round.
  function maybeDistill() {
    try {
      const claims = claimStore.all();
      const inferredTimes = claims.filter(c => c.source === "inferred").map(c => c.validFromMs);
      const lastDistillMs = inferredTimes.length ? Math.max(...inferredTimes) : null;
      const nowMs = Date.now();

      const fb = feedback.all();
      const newFeedbackSince = fb.filter(f => Date.parse(f.at) > (lastDistillMs ?? 0)).length;
      const doFb = shouldDistill({ lastDistillMs, nowMs, newFeedbackSince });

      const turns = chatStore.all();
      const newTurnsSince = turns.filter(t => t.role === "user" && Date.parse(t.at) > (lastDistillMs ?? 0)).length;
      const doChat = shouldDistillChat({ lastDistillMs, nowMs, newTurnsSince });

      if (!doFb && !doChat) return;
      log(`distill: triggering fb=${doFb}(${newFeedbackSince}) chat=${doChat}(${newTurnsSince}) last=${lastDistillMs}`);

      const fbP = doFb
        ? distillClaims({ feedback: fb, runAgent, nowMs, idPrefix: `d${nowMs}`, logger: log })
        : Promise.resolve<PreferenceClaim[]>([]);
      const chatP = doChat
        ? distillChatClaims({ chatTurns: turns, cards: cards.all(), runAgent, nowMs, idPrefix: `c${nowMs}`, logger: log })
        : Promise.resolve<PreferenceClaim[]>([]);

      void Promise.all([fbP, chatP])
        .then(([fbClaims, chatClaims]) => {
          const fresh = [...fbClaims, ...chatClaims];
          if (!fresh.length) { log("distill: no claims produced"); return; }
          claimStore.save(mergeClaims(claims, fresh));
          log(`distill: saved ${fresh.length} inferred claims (fb=${fbClaims.length} chat=${chatClaims.length})`);
          refreshPreferenceProfile();
        })
        .catch(e => log(`distill failed: ${String(e).slice(0, 120)}`));
    } catch (e) {
      log(`maybeDistill error: ${String(e).slice(0, 120)}`);
    }
  }

  // Chat calls burn the same codex budget as recommendation runs — count them
  // in the daily panel telemetry the same way instrumentRunAgent does.
  const runChat: typeof runCodexChat = async (o) => {
    const r = await runCodexChat(o);
    dailyTelemetry.bump("call");
    if (r.telemetry.costUsd != null) dailyTelemetry.bump("cost", r.telemetry.costUsd);
    return r;
  };
  const chatService = new ChatService({
    findCard: (id) => cards.all().find(c => c.id === id),
    chats: chatStore,
    buildContext: (card) => buildChatContext({
      card,
      chronicleDir: chronicleResourcesDir(),
      memorySummaryFile: memorySummaryPath(),
      goalsFile: goalsPath(),
      feedback: feedback.all(),
      claims: claimStore.all(),
      nowMs: Date.now(),
    }),
    readLatestSummary: () => {
      const newest = pickNewest(chronicleResourcesDir());
      if (!newest) return null;
      try { return { file: path.basename(newest), content: fs.readFileSync(newest, "utf8") }; }
      catch { return null; }
    },
    runChat,
    logger: log,
  });

  const pipeline = new Pipeline({
    chronicleDir: chronicleResourcesDir(),
    memorySummaryFile: memorySummaryPath(),
    preferenceProfileFile: preferenceProfilePath(),
    goalsFile: goalsPath(),
    scenes, goals, feedback, cards,
    runAgent,
    loadClaims: () => claimStore.all(),
    onCard: (c) => { dailyTelemetry.bump("card"); broadcastCard(c); },
    logger: log,
  });
  const processingSummaries = new Set<string>();

  // IPC handlers
  ipcMain.handle("scenes:list", () => scenes.list());
  ipcMain.handle("scenes:upsert", (_, s) => scenes.upsert(s));
  ipcMain.handle("scenes:delete", (_, id: string) => scenes.delete(id));
  ipcMain.handle("goals:read", () => goals.read());
  ipcMain.handle("goals:write", (_, c: string) => goals.write(c));
  ipcMain.handle("cards:history", (_, limit: number) => cards.activeHistory(limit));
  ipcMain.handle("status:get", (): RecommenderStatus => buildStatus());
  ipcMain.handle("metrics:get", () => computeMetrics({
    cards: cards.all(),
    feedback: feedback.all(),
    chronicleDir: chronicleResourcesDir(),
  }));
  ipcMain.handle("cards:open", async (_, cardId: string) => {
    const card = cards.history(200).find(c => c.id === cardId);
    if (!card) return;
    const action = resolveCardOpenAction(card.url);
    if (action.kind === "none") return;
    if (action.kind === "reveal") shell.showItemInFolder(action.target);
    else await shell.openExternal(action.target);
    feedback.append({
      cardId, sceneId: card.sceneId, at: new Date().toISOString(), action: "opened",
      cardSnapshot: { title: card.title, tags: card.tags, sourceType: card.sourceType, url: card.url },
    });
    refreshPreferenceProfile();
  });
  const VALID_DISLIKE_REASONS = new Set(["duplicate", "irrelevant", "bad-timing", "too-generic"]);
  ipcMain.handle("cards:dislike", (_, cardId: string, reason?: string, reasonCode?: string) => {
    const card = cards.history(200).find(c => c.id === cardId);
    if (!card) return;
    const at = new Date().toISOString();
    const userCode = reasonCode && VALID_DISLIKE_REASONS.has(reasonCode)
      ? (reasonCode as DislikeReasonCode)
      : undefined;
    feedback.append({
      cardId, sceneId: card.sceneId, at, action: "disliked", reason,
      reasonCode: userCode,
      reasonSource: userCode ? "user" : undefined,
      cardSnapshot: { title: card.title, tags: card.tags, sourceType: card.sourceType, url: card.url },
    });
    refreshPreferenceProfile();
    // No one-tap code but the user typed a reason → infer one in the background
    // so the free-text path stops landing as unspecified. Never blocks the UI.
    if (!userCode && reason?.trim()) {
      void inferReasonCode({ reason, cardTitle: card.title, runAgent, logger: log })
        .then(code => {
          if (code && feedback.updateReasonCode(cardId, at, code, "inferred")) {
            log(`dislike reason inferred: ${code} for "${card.title}"`);
            refreshPreferenceProfile();
          }
        })
        .catch(e => log(`inferReasonCode failed: ${String(e).slice(0, 120)}`));
    }
  });
  ipcMain.handle("cards:skip", (_, cardId: string) => {
    const card = cards.history(200).find(c => c.id === cardId);
    if (!card) return;
    feedback.append({
      cardId, sceneId: card.sceneId, at: new Date().toISOString(), action: "skipped",
      cardSnapshot: { title: card.title, tags: card.tags, sourceType: card.sourceType, url: card.url },
    });
    refreshPreferenceProfile();
  });
  ipcMain.handle("events:view", (_, cardId: string, ms: number, surface: "preview" | "panel") => {
    const card = cards.history(200).find(c => c.id === cardId);
    if (!card) return;
    if (!Number.isFinite(ms) || ms <= 0) return;
    if (surface !== "preview" && surface !== "panel") return;
    events.append({
      type: "viewed", cardId, sceneId: card.sceneId,
      at: new Date().toISOString(), ms: Math.round(ms), surface,
    });
    // No profile refresh here — view flushes are frequent; the next
    // open/dislike/skip/summary tick rebuilds the profile with them.
  });
  ipcMain.handle("pipeline:runNow", async (_, sceneId: string) => {
    const scene = scenes.list().find(s => s.id === sceneId);
    if (!scene) return { ok: false, detail: "scene-not-found" };
    const newest = pickNewest(chronicleResourcesDir());
    if (!newest) return { ok: false, detail: "no-chronicle-summary" };
    const r = await pipeline.runOnce(scene, newest, { ignoreThrottle: true });
    lastRoundAt = new Date().toISOString(); lastRoundOk = r.kind === "card";
    refreshStatus();
    return { ok: r.kind === "card", detail: r.kind };
  });

  ipcMain.handle("chat:history", (_e, cardId: string) => chatStore.historyFor(cardId));
  ipcMain.handle("chat:ask", async (_e, cardId: string, question: string) => {
    if (Date.now() < authBlockedUntilMs) {
      return { kind: "auth-error", message: "codex 认证失败，稍后再试" };
    }
    const r = await chatService.ask(cardId, question);
    if (r.kind === "auth-error") {
      consecutiveAuthErrors++;
      authBlockedUntilMs = Date.now() + computeAuthBackoff();
      log(`codex auth error during chat (streak=${consecutiveAuthErrors})`);
    } else if (r.kind === "ok") {
      consecutiveAuthErrors = 0;
    }
    refreshStatus();
    return r;
  });
  ipcMain.handle("chat:cancel", (_e, cardId: string) => { chatService.cancel(cardId); });
  ipcMain.handle("link:open", async (_e, url: string) => {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return;
    } catch { return; }
    await shell.openExternal(url);
  });

  // Renderer-driven dynamic window sizing. The user can drag the window
  // anywhere; we keep the bottom-right corner of the window stable when the
  // size changes (so Rail / Panel grow leftward + upward from whatever spot
  // the user parked the widget).
  ipcMain.handle("window:setBounds", (_, w: number, h: number) => {
    if (!mainWin || mainWin.isDestroyed()) return;
    if (process.env.ASIDE_DEBUG_WINDOW === "1") return;
    // Hard lock: ignore renderer-driven resize while a stash tween is in
    // flight or the window is currently stashed. Otherwise a hover during the
    // slide gets the wrong anchor and the window jumps.
    if (isStashAnimating || stashedTargetX !== null) return;
    const width = Math.max(80, Math.round(w));
    const height = Math.max(120, Math.round(h));
    const cur = mainWin.getBounds();
    const brX = cur.x + cur.width;
    const brY = cur.y + cur.height;
    let x = brX - width;
    let y = brY - height;
    // Clamp inside the work area so the bottom-right rail can't be dragged
    // off-screen by a resize.
    const { workArea } = screen.getPrimaryDisplay();
    x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));
    y = Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height));
    try { mainWin.setBounds({ x, y, width, height }, false); } catch {}
    // If we were stashed, recompute the targets so the next unstash still
    // ends at the right place even after a width change.
    if (stashedTargetX !== null) {
      const wRight = workArea.x + workArea.width;
      stashedTargetX = wRight - STASH_TRIGGER_W;
      unstashedTargetX = wRight - width;
    }
  });

  // Renderer-driven stash. The renderer decides when to stash (e.g. after the
  // user's cursor leaves Aside for 1.2s) and when to peek back (when the cursor
  // hits a 1-px-wide trigger strip on the far right of the window).
  ipcMain.handle("window:setStashed", async (_, stashed: boolean) => {
    if (!mainWin || mainWin.isDestroyed()) return;
    if (process.env.ASIDE_DEBUG_WINDOW === "1") {
      log(`stash skipped: DEBUG_WINDOW mode`);
      return;
    }
    const b = mainWin.getBounds();
    const { workArea } = screen.getPrimaryDisplay();
    const wRight = workArea.x + workArea.width;
    log(`stash request: stashed=${stashed} bounds=${b.x},${b.y} ${b.width}x${b.height} wRight=${wRight}`);
    if (stashed) {
      // User explicitly opted into auto-stash. Slide the window to the right
      // edge regardless of its current position — the smooth tween makes the
      // motion visible so it doesn't feel like "disappearing".
      if (unstashedTargetX === null) unstashedTargetX = b.x;
      stashedTargetX = wRight - STASH_TRIGGER_W;
      log(`stashing: ${b.x} → ${stashedTargetX}`);
      await tweenWindowX(stashedTargetX);
    } else {
      // Unstash: prefer the remembered shown-x, but **always** clamp into
      // the work area so we can't end up off-screen if state got weird.
      let target = unstashedTargetX ?? (wRight - b.width);
      target = Math.max(workArea.x, Math.min(target, wRight - b.width));
      log(`unstashing: ${b.x} → ${target}`);
      await tweenWindowX(target);
      stashedTargetX = null;
      unstashedTargetX = null;
    }
  });

  async function processSummary(file: string, source: "cold-start" | "watcher") {
    const base = path.basename(file);
    if (summaryCursor.hasHandled(file, cards.history(20))) {
      log(`${source} ${base}: already handled, skipping`);
      return;
    }
    if (processingSummaries.has(base)) {
      log(`${source} ${base}: already processing, skipping duplicate trigger`);
      return;
    }
    const summaryLock = summaryLocks.tryAcquire(file);
    if (!summaryLock) {
      log(`${source} ${base}: locked by another runtime, skipping duplicate trigger`);
      return;
    }

    let completed = false;
    let authInterrupted = false;
    processingSummaries.add(base);
    try {
      if (Date.now() < authBlockedUntilMs) {
        log(`${source} ${base}: codex auth blocked, skip until ${new Date(authBlockedUntilMs).toISOString()}`);
        return;
      }
      log(`${source} ${base}: processing started`);
      const preferenceText = refreshPreferenceProfile();

      // Meta-selector flow:
      //   1. Filter to enabled, not-throttled, not-capped scenes.
      //   2. If 0 → skip silently.
      //   3. If 1 → run it directly (no need to pay for meta).
      //   4. If 2+ → ask meta-selector which 0-2 to fire.
      const enabled = scenes.list().filter(s => s.enabled);
      const candidates = enabled.filter(s => !pipeline.isThrottled(s));
      log(`${source} ${base}: ${enabled.length} enabled, ${candidates.length} candidates after throttle filter`);
      if (candidates.length === 0) {
        completed = true;
        return;
      }

      // Phase 3 gate: decide whether to interrupt at all BEFORE paying for meta.
      // Cheap + local; stays silent in meetings and within a cooldown.
      const gateKnownTopics = [...new Set(feedback.all().flatMap(f => f.cardSnapshot.tags ?? []))];
      let gateText = "";
      try { gateText = fs.readFileSync(file, "utf8"); } catch { /* deleted mid-scan */ }
      const gateLastCardAt = cards.history(1)[0]?.createdAt ?? null;
      const gateDecision = gate({
        now: extractNow(gateText, gateKnownTopics),
        minutesSinceLastCard: gateLastCardAt ? (Date.now() - Date.parse(gateLastCardAt)) / 60_000 : null,
        lastOutcome: feedback.recent(1)[0]?.action ?? null,
      });
      if (!gateDecision.act) {
        log(`${source} ${base}: gate wait — ${gateDecision.reason}`);
        completed = true;
        return;
      }

      let firedIds: string[];
      if (candidates.length === 1) {
        firedIds = [candidates[0].id];
      } else {
        // Build lightweight meta context from disk.
        const profile = fs.existsSync(memorySummaryPath())
          ? trimProfile(fs.readFileSync(memorySummaryPath(), "utf8"))
          : "";
        const goalsText = goals.read();
        const lastCardAt = cards.history(1)[0]?.createdAt ?? null;
        // Summaries after the last delivered card are still "unserved" context.
        // Include them in meta so a no-fire 10min tick doesn't get forgotten.
        const all = pickSince(chronicleResourcesDir(), lastCardAt, 8);
        const triggerName = path.basename(file);
        const tail = all
          .filter(f => path.basename(f) !== triggerName)
          .slice(-6)
          .map(f => {
            const c = fs.readFileSync(f, "utf8");
            return `--- ${path.basename(f)} ---\n${c.length > 1800 ? c.slice(0, 1800) + "\n…[truncated]" : c}`;
          }).join("\n\n");
        const triggerContent = fs.readFileSync(file, "utf8");
        const triggerForMeta = triggerContent.length > 3000
          ? triggerContent.slice(0, 3000) + "\n…[truncated]"
          : triggerContent;
        const recentCardSnapshots = cards.history(12).map(c => ({
          sceneName: c.sceneName, title: c.title, at: c.createdAt, sourceType: c.sourceType, tags: c.tags,
        }));
        const selection = await selectScenes({
          candidates,
          longTermProfile: profile,
          preferenceProfile: preferenceText,
          goals: goalsText,
          recentSummariesTail: tail,
          triggerSummary: triggerForMeta,
          recentCards: recentCardSnapshots,
          lastCardAt,
          runAgent,
          logger: log,
          maxFire: META_DEFAULT_MAX_FIRE,
        });
        if (selection.authError) {
          consecutiveAuthErrors++;
          const backoff = computeAuthBackoff();
          authBlockedUntilMs = Date.now() + backoff;
          log(`codex auth error during meta (streak=${consecutiveAuthErrors}); blocking for ${backoff / 60_000}min`);
          authInterrupted = true;
          return;
        }
        firedIds = selection.fire;
        if (firedIds.length === 0) {
          log(`meta returned empty fire list, skipping all scenes this round`);
          completed = true;
          return;
        }
      }

      for (const sceneId of firedIds) {
        const scene = candidates.find(s => s.id === sceneId);
        if (!scene) continue;
        try {
          const r = await pipeline.runOnce(scene, file);
          lastRoundAt = new Date().toISOString(); lastRoundOk = r.kind === "card";
          refreshStatus();
          if (r.kind === "card") {
            // Successful delivery — reset auth error streak.
            consecutiveAuthErrors = 0;
          }
          // Bail the whole round on auth errors so we don't burn more spawns.
          if (r.kind === "agent-failed" && (r.detail === "auth-error" || /auth/i.test(r.detail))) {
            consecutiveAuthErrors++;
            const backoff = computeAuthBackoff();
            authBlockedUntilMs = Date.now() + backoff;
            log(`codex auth error during scene ${scene.id} (streak=${consecutiveAuthErrors}); blocking for ${backoff / 60_000}min`);
            authInterrupted = true;
            break;
          }
        } catch (e) {
          log(`pipeline error for scene ${scene.id}: ${String(e)}`);
        }
      }
      completed = !authInterrupted;
    } catch (e) {
      log(`${source} ${base}: processing error: ${String(e)}`);
    } finally {
      summaryLock.release();
      processingSummaries.delete(base);
      if (completed) {
        summaryCursor.mark(file);
        log(`${source} ${base}: marked handled`);
      } else {
        log(`${source} ${base}: left unhandled for retry`);
      }
    }
  }

  createWindow();

  // On cold start, catch up only the freshest already-written summary. This
  // keeps first launch useful while summary-cursor.json prevents dev rebuilds
  // from paying for the same meta decision repeatedly.
  mainWin!.webContents.once("did-finish-load", () => {
    surfaceWindow();
    refreshStatus();
    const newest = pickNewest(chronicleResourcesDir());
    if (!newest) {
      log("cold start: window surfaced, no chronicle summary found");
      return;
    }
    const base = path.basename(newest);
    if (!isLiveSummaryFile(newest)) {
      log(`cold start: newest ${base} is outside live window, waiting for next tick`);
      return;
    }
    let ageMs = Number.POSITIVE_INFINITY;
    try { ageMs = Date.now() - fs.statSync(newest).mtimeMs; } catch {}
    if (ageMs > COLD_START_CATCHUP_MAX_AGE_MS) {
      log(`cold start: newest ${base} is ${Math.round(ageMs / 60_000)}min old, waiting for next tick`);
      return;
    }
    if (summaryCursor.hasHandled(newest, cards.history(20))) {
      log(`cold start: newest ${base} already handled, waiting for next tick`);
      return;
    }
    log(`cold start: processing fresh ${base} (${Math.round(ageMs / 1000)}s old)`);
    setTimeout(() => { void processSummary(newest, "cold-start"); }, 500);
  });

  // Live watcher
  process.on("unhandledRejection", (reason) => {
    log(`unhandled rejection: ${String(reason)}`);
  });

  const watcher = new ChronicleWatcher(chronicleResourcesDir());
  try {
    const started = watcher.start((file) => { void processSummary(file, "watcher"); });
    log(`watcher started: ${started}`);
  } catch (e) {
    log(`watcher failed to start: ${String(e)}`);
  }
  setInterval(refreshStatus, 60_000);
  // Idle reflection on its own cadence; shouldDistill throttles the real work.
  setInterval(() => maybeDistill(), 30 * 60_000);
  void maybeDistill();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
