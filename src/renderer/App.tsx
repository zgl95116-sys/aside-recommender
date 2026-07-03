import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Card, DislikeReasonCode } from "../shared/types";
import { Rail } from "./Rail";
import { Preview } from "./Preview";
import { Panel } from "./Panel";
import { Settings } from "./Settings";
import { usePrefs, loadSeen, saveSeen } from "./usePrefs";
import { deriveViewTarget, ViewSessionTracker } from "./viewSession";

type View = "idle" | "expanded" | "settings";

// Window sizing. We anchor the bottom-right corner of the window to the
// bottom-right corner of the work area (handled in main); the renderer just
// asks main for a size, and main re-anchors. Growth happens leftward + upward.
const RAIL_RESERVE = 64 + 24 + 24; // rail + L pad + R pad = 112
const GAP = 12;
const PREVIEW_W = 320;
const PANEL_W = 380;
const FRAME_W = RAIL_RESERVE + GAP + PANEL_W;

const SIZES = {
  // Keep the transparent BrowserWindow width stable. Resizing the native
  // window on every hover was the source of the visible jump/afterimage.
  idle:     { w: FRAME_W, h: 560 },
  preview:  { w: FRAME_W, h: 560 },
  expanded: { w: FRAME_W, h: 720 },
  settings: { w: FRAME_W, h: 820 },
};
// Minimum room kept above the Rail's content so growing card lists don't
// truncate the orb. We measure the rail with ResizeObserver and re-size up
// to a cap; this is the cap.
const MAX_WINDOW_H = 900;

export function App() {
  const [prefs, setPrefs] = usePrefs();
  const [history, setHistory] = useState<Card[]>([]);
  const [seen, setSeen] = useState<Set<string>>(() => loadSeen());

  const [view, setView] = useState<View>("idle");
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  // Bridge gaps between consecutive tile-hovers. Without a small delay on
  // setHoverIndex(null), moving between adjacent tiles briefly clears hover
  // and makes the preview blink.
  const hoverNullTimerRef = useRef<number | null>(null);
  const hoverInstant = useCallback((i: number) => {
    if (hoverNullTimerRef.current != null) {
      clearTimeout(hoverNullTimerRef.current);
      hoverNullTimerRef.current = null;
    }
    setHoverIndex(i);
  }, []);
  const hoverDelayedNull = useCallback(() => {
    if (hoverNullTimerRef.current != null) clearTimeout(hoverNullTimerRef.current);
    hoverNullTimerRef.current = window.setTimeout(() => {
      setHoverIndex(null);
      hoverNullTimerRef.current = null;
    }, 140); // 140ms is long enough to cover a tile-to-tile sweep but short enough to feel responsive
  }, []);
  const [panelClosing, setPanelClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const showView = useCallback((next: View) => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setPanelClosing(false);
    setView(next);
  }, []);
  const collapseView = useCallback(() => {
    if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    setHoverIndex(null);
    if (view === "idle") {
      setPanelClosing(false);
      return;
    }
    setPanelClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setPanelClosing(false);
      setView("idle");
      closeTimerRef.current = null;
    }, 170);
  }, [view]);
  useEffect(() => {
    return () => {
      if (closeTimerRef.current != null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);
  const [focusIndex, setFocusIndex] = useState(0);
  const [pulsing, setPulsing] = useState(false);
  const [justArrivedId, setJustArrivedId] = useState<string | null>(null);

  // ── Auto-stash ────────────────────────────────────────────────────────
  // When the cursor leaves Aside for STASH_DELAY_MS, ask main to slide the
  // window off-screen, leaving only a 1-px-wide trigger strip at the screen
  // edge. Cursor touching that strip immediately unstashes.
  const [stashed, setStashed] = useState(false);
  const stashTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const STASH_DELAY_MS = 1000;
  const requestStash = useCallback((s: boolean) => {
    if (s === stashed) return;
    setStashed(s);
    window.aside.setStashed(s).catch(() => {});
    // After unstash settles, re-fire pushBounds so the window resumes the
    // size implied by current view+hover. Without this, lastBoundsRef stays
    // populated from before the stash and pushBounds dedupe never re-syncs.
    if (!s) {
      setTimeout(() => {
        lastBoundsRef.current = { w: 0, h: 0 };
        pushBounds();
      }, 360); // > tween duration
    }
  }, [stashed]);
  const clearStashTimer = useCallback(() => {
    if (stashTimerRef.current != null) {
      clearTimeout(stashTimerRef.current);
      stashTimerRef.current = null;
    }
  }, []);
  const armStash = useCallback(() => {
    clearStashTimer();
    if (!prefs.autoStash) return;   // gated by user pref
    stashTimerRef.current = window.setTimeout(() => {
      // Only stash if we're idle (don't yank the panel out from under a click).
      requestStash(true);
      stashTimerRef.current = null;
    }, STASH_DELAY_MS);
  }, [clearStashTimer, requestStash, prefs.autoStash]);
  const cancelStash = useCallback(() => {
    clearStashTimer();
    if (stashed) requestStash(false);
  }, [clearStashTimer, requestStash, stashed]);

  // ── Auto-collapse ─────────────────────────────────────────────────────
  // When the cursor leaves every Aside region while a panel/preview/settings
  // view is open, collapse back to the idle rail after a short grace period.
  // This is the "tuck away once you stop paying attention" behavior: the rail
  // (the side dock) stays put, only the expanded frame slides shut.
  const AUTO_COLLAPSE_MS = 600;
  const collapseIdleTimerRef = useRef<number | null>(null);
  const cancelCollapse = useCallback(() => {
    if (collapseIdleTimerRef.current != null) {
      window.clearTimeout(collapseIdleTimerRef.current);
      collapseIdleTimerRef.current = null;
    }
  }, []);
  const armCollapse = useCallback(() => {
    if (collapseIdleTimerRef.current != null) window.clearTimeout(collapseIdleTimerRef.current);
    collapseIdleTimerRef.current = window.setTimeout(() => {
      collapseIdleTimerRef.current = null;
      collapseView();
    }, AUTO_COLLAPSE_MS);
  }, [collapseView]);
  useEffect(() => () => cancelCollapse(), [cancelCollapse]);

  // Unified region hover handlers. Entering ANY Aside region (rail, preview,
  // panel, settings, or the edge strip) keeps the widget alive; leaving arms
  // the right auto-hide — collapse the open frame, or, when already idle,
  // stash the rail off-screen if the user opted into auto-stash. Because the
  // regions are separate fixed elements, a 600ms debounce easily survives the
  // 12px gap when sweeping the cursor from the rail onto the panel.
  const onRegionEnter = useCallback(() => {
    pointerInsideRef.current = true;
    cancelCollapse();
    cancelStash();
  }, [cancelCollapse, cancelStash]);
  const onRegionLeave = useCallback(() => {
    pointerInsideRef.current = false;
    // First collapse any open panel back to the rail (600ms), then tuck the
    // whole rail off-screen to the edge strip (1000ms). Net effect: once the
    // cursor leaves, the widget fully hides itself to the side.
    if (view !== "idle") armCollapse();
    armStash();
  }, [view, armCollapse, armStash]);
  useEffect(() => {
    if (!prefs.autoStash || stashed || view !== "idle" || justArrivedId) return;
    if (pointerInsideRef.current) return;
    armStash();
    return clearStashTimer;
  }, [prefs.autoStash, stashed, view, justArrivedId, armStash, clearStashTimer]);

  const tileRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const registerTile = useCallback(
    (i: number, el: HTMLButtonElement | null) => {
      if (el) tileRefs.current[i] = el;
      else delete tileRefs.current[i];
    },
    [],
  );

  // The Rail's visible queue: history minus seen, newest first.
  const cards = history.filter((c) => !seen.has(c.id));

  // ── Implicit attention tracking ───────────────────────────────────────
  // Content-view sessions (preview hover / panel focus) flush to main as
  // events.jsonl rows; the preference profile reads them on next rebuild.
  const viewTrackerRef = useRef<ViewSessionTracker | null>(null);
  if (viewTrackerRef.current === null) viewTrackerRef.current = new ViewSessionTracker();
  const viewTarget = deriveViewTarget(view, hoverIndex, focusIndex, panelClosing, cards);
  const viewTargetRef = useRef(viewTarget);
  viewTargetRef.current = viewTarget;
  const viewTargetKey = viewTarget ? `${viewTarget.cardId} ${viewTarget.surface}` : "";
  useEffect(() => {
    const flush = viewTrackerRef.current?.update(viewTargetRef.current, Date.now());
    if (flush) window.aside.recordCardView(flush.cardId, flush.ms, flush.surface).catch(() => {});
  }, [viewTargetKey]);
  useEffect(() => () => {
    const flush = viewTrackerRef.current?.end(Date.now());
    if (flush) window.aside.recordCardView(flush.cardId, flush.ms, flush.surface).catch(() => {});
  }, []);

  // ── Load + subscribe ────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    const syncHistory = () => {
      window.aside.history(50).then((h) => alive && setHistory(h)).catch(() => {});
    };
    syncHistory();
    // Backstop for missed IPC events: dev reloads, external run-now scripts, or
    // a card written while the renderer is not yet subscribed should still
    // appear without requiring a full app restart.
    const syncTimer = window.setInterval(syncHistory, 3000);
    const off = window.aside.onCard((c) => {
      setHistory((prev) => [c, ...prev]);
      setJustArrivedId(c.id);
      setPulsing(true);
      setTimeout(() => setPulsing(false), 1400);
      setTimeout(() => setJustArrivedId(null), 1800);
    });
    return () => { alive = false; window.clearInterval(syncTimer); off(); };
  }, []);

  useEffect(() => { saveSeen(seen); }, [seen]);

  // Any time the user actively expands / opens settings / a new card arrives,
  // cancel pending stash and un-stash if currently stashed.
  useEffect(() => {
    if (view !== "idle") cancelStash();
  }, [view, cancelStash]);
  useEffect(() => {
    if (justArrivedId) cancelStash();
  }, [justArrivedId, cancelStash]);

  // ── Window resize (the heart of this widget's UX) ─────────────────────
  // Effective view for sizing purposes — hover only matters when idle.
  const sizingView: keyof typeof SIZES =
    view === "settings" ? "settings"
    : view === "expanded" ? "expanded"
    : (hoverIndex != null && cards[hoverIndex]) ? "preview"
    : "idle";
  const previewCard = view === "idle" && hoverIndex != null ? cards[hoverIndex] ?? null : null;

  // Refs for the four region containers — we measure their actual rendered
  // bounding box to compute the window size (avoids "上面截断" when content
  // grows past the hardcoded SIZES height).
  const railWrapRef = useRef<HTMLDivElement | null>(null);
  const panelWrapRef = useRef<HTMLDivElement | null>(null);
  const settingsWrapRef = useRef<HTMLDivElement | null>(null);

  // Track the last bounds we asked main for. Skip the IPC if nothing changed —
  // a redundant resize would yield-back and trigger another ResizeObserver
  // event, manifesting as visible jitter on the rail/preview during hover.
  const lastBoundsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  function pushBounds() {
    // While stashed, the window is parked off-screen. Don't fight the
    // stash position with hover-driven resize — main also locks setBounds
    // in this state, but skipping here is cheaper and keeps the lastBounds
    // cache accurate for when we unstash.
    if (stashed) return;
    const sizing = SIZES[sizingView];
    let h = sizing.h;
    const railH = railWrapRef.current?.offsetHeight ?? 0;
    if (railH + 48 > h) h = railH + 48;
    if (sizingView === "expanded") {
      const pH = panelWrapRef.current?.offsetHeight ?? 0;
      if (pH + 48 > h) h = pH + 48;
    } else if (sizingView === "settings") {
      const pH = settingsWrapRef.current?.offsetHeight ?? 0;
      if (pH + 48 > h) h = pH + 48;
    }
    h = Math.min(h, MAX_WINDOW_H);
    if (lastBoundsRef.current.w === sizing.w && lastBoundsRef.current.h === h) return;
    lastBoundsRef.current = { w: sizing.w, h };
    window.aside.setWindowBounds(sizing.w, h).catch(() => {});
  }

  useEffect(() => { pushBounds(); }, [sizingView, cards.length, stashed]);

  // Re-measure when content actually changes height.
  useEffect(() => {
    const ro = new ResizeObserver(() => pushBounds());
    if (railWrapRef.current) ro.observe(railWrapRef.current);
    if (panelWrapRef.current) ro.observe(panelWrapRef.current);
    if (settingsWrapRef.current) ro.observe(settingsWrapRef.current);
    return () => ro.disconnect();
  }, [view, hoverIndex, cards.length]);

  // Preview no longer aligns vertically per tile — it anchors to bottom-right
  // (same as the Rail) so it stays put while you sweep across tiles. The
  // per-tile alignment caused the visible "jump" when the window resized or
  // a new card arrived.

  // ── Keyboard ──────────────────────────────────────────────────────────
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA") {
        if (e.key === "Escape" && view !== "idle") {
          (e.target as HTMLElement).blur();
        }
        return;
      }

      if (e.code === "Space" || e.key === "`") {
        e.preventDefault();
        if (view === "expanded") collapseView();
        else showView("expanded");
        setFocusIndex(0);
      } else if (e.key === "Escape") {
        if (view === "settings") showView("expanded");
        else collapseView();
        setHoverIndex(null);
      } else if (e.key === "j" || e.key === "ArrowDown") {
        if (view === "expanded") {
          setFocusIndex((i) => Math.min(i + 1, cards.length - 1));
        }
      } else if (e.key === "k" || e.key === "ArrowUp") {
        if (view === "expanded") {
          setFocusIndex((i) => Math.max(i - 1, 0));
        }
      } else if (e.key === "Enter") {
        if (view === "expanded" && cards[focusIndex]) openCard(cards[focusIndex]);
      } else if (e.key === "d") {
        if (view === "expanded" && cards[focusIndex]) skipCard(cards[focusIndex]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, cards, focusIndex, showView, collapseView]);

  // ── Card actions ──────────────────────────────────────────────────────
  function openCard(card: Card) {
    window.aside.openCard(card.id).catch(() => {});
    markSeen(card.id);
  }
  function skipCard(card: Card) {
    window.aside.skipCard(card.id).catch(() => {});
    markSeen(card.id);
  }
  function dislikeCard(card: Card, reason?: string, reasonCode?: DislikeReasonCode) {
    window.aside.dislikeCard(card.id, reason, reasonCode).catch(() => {});
    markSeen(card.id);
  }
  function markSeen(id: string) {
    setSeen((s) => {
      if (s.has(id)) return s;
      const next = new Set(s);
      next.add(id);
      return next;
    });
    setFocusIndex((i) => Math.max(0, Math.min(i, cards.length - 2)));
  }

  // ── Render ────────────────────────────────────────────────────────────
  return (
    <>
      {/* Trigger strip: pinned to the LEFT edge of the window (8px wide).
          Why left, not right? When stashed, main slides the window's x to
          (workArea.right - 8), so the window's leftmost 8px are the only
          slice still on-screen — and they sit at the screen's right edge.
          That's where the cursor needs to find the strip. */}
      <div
        className="aside-region"
        onMouseEnter={onRegionEnter}
        // If the cursor leaves the trigger strip without going into the rail,
        // re-arm stash. Otherwise: stashed → mouse touches strip → unstash →
        // mouse moves away → window stays open forever ("误打开" scenario).
        onMouseLeave={onRegionLeave}
        style={{
          position: "fixed",
          left: 0, top: 0, bottom: 0,
          width: 8,
          zIndex: 100,
          // Subtle visual cue so the user knows where to hover when stashed.
          background: stashed ? "rgba(99,102,241,0.35)" : "transparent",
          transition: "background var(--aside-motion-standard) var(--aside-ease-standard)",
        }}
      />

      {/* Rail — always visible, anchored to bottom-right of the window
          (which itself is anchored to the bottom-right of the work area, so
          the rail's screen position is stable across all window resizes). */}
      <div
        ref={railWrapRef}
        className="aside-region"
        onMouseEnter={onRegionEnter}
        onMouseLeave={onRegionLeave}
        style={{
          position: "fixed", right: 24, bottom: 24,
          zIndex: 10,
        }}
      >
        <Rail
          cards={cards}
          hoverIndex={view === "idle" ? hoverIndex : null}
          focusIndex={view === "expanded" ? focusIndex : null}
          justArrivedId={justArrivedId}
          theme={prefs.theme}
          density={prefs.density}
          sceneMode={prefs.sceneMode}
          pulsing={pulsing}
          expanded={view !== "idle"}
          onHoverTile={(i) => { if (view === "idle") hoverInstant(i); }}
          onLeaveTile={() => hoverDelayedNull()}
          onClickTile={(i) => {
            setFocusIndex(i);
            showView("expanded");
            setHoverIndex(null);
          }}
          onOrbClick={() => {
            if (view === "idle") showView("expanded");
            else collapseView();
            setFocusIndex(0);
          }}
          tileRef={registerTile}
        />
      </div>

      {/* Hover preview */}
      {view === "idle" && (
        // Preview itself uses position:fixed. Keep the container mounted so
        // hover sweeps crossfade content instead of replaying an enter motion.
        <Preview
          card={previewCard}
          visible={Boolean(previewCard)}
          theme={prefs.theme}
          sceneMode={prefs.sceneMode}
          showWhy
          width={PREVIEW_W}
        />
      )}

      {/* Expanded panel */}
      {view === "expanded" && (
        <div ref={panelWrapRef} className="aside-region"
          onMouseEnter={onRegionEnter} onMouseLeave={onRegionLeave}
          style={{
          position: "fixed",
          right: RAIL_RESERVE + GAP - 24, // 100px from window right → 12px gap to rail
          bottom: 24,
          maxHeight: "calc(100vh - 48px)",
          zIndex: 11,
        }}>
          <Panel
            cards={cards}
            focusIndex={Math.min(focusIndex, Math.max(0, cards.length - 1))}
            theme={prefs.theme}
            sceneMode={prefs.sceneMode}
            width={PANEL_W}
            exiting={panelClosing}
            onSelectIndex={setFocusIndex}
            onOpen={openCard}
            onSkip={skipCard}
            onDislike={dislikeCard}
            onCollapse={collapseView}
            onOpenSettings={() => showView("settings")}
          />
        </div>
      )}

      {/* Settings */}
      {view === "settings" && (
        <div ref={settingsWrapRef} className="aside-region"
          onMouseEnter={onRegionEnter} onMouseLeave={onRegionLeave}
          style={{
          position: "fixed",
          right: RAIL_RESERVE + GAP - 24,
          bottom: 24,
          maxHeight: "calc(100vh - 48px)",
          zIndex: 11,
        }}>
          <Settings
            theme={prefs.theme}
            prefs={prefs}
            setPrefs={setPrefs}
            width={PANEL_W}
            onBack={() => showView("expanded")}
          />
        </div>
      )}
    </>
  );
}
