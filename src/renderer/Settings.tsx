import React, { useEffect, useState } from "react";
import type { Scene, RecommenderStatus, RecommenderMetrics } from "../shared/types";
import { railTheme, ORB_GRADIENT } from "./theme";
import type { Theme, SceneMode, Density } from "./theme";

export function Settings({
  theme, prefs, setPrefs, width = 380, onBack,
}: {
  theme: Theme;
  prefs: { theme: Theme; sceneMode: SceneMode; density: Density; autoStash: boolean };
  setPrefs: (p: Partial<{ theme: Theme; sceneMode: SceneMode; density: Density; autoStash: boolean }>) => void;
  width?: number;
  onBack: () => void;
}) {
  const T = railTheme(theme);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [goals, setGoals] = useState("");
  const [status, setStatus] = useState<RecommenderStatus | null>(null);
  const [metrics, setMetrics] = useState<RecommenderMetrics | null>(null);
  const [draft, setDraft] = useState<Scene | null>(null);

  useEffect(() => {
    window.aside.listScenes().then(setScenes);
    window.aside.readGoals().then(setGoals);
    window.aside.status().then(setStatus);
    window.aside.metrics().then(setMetrics).catch(() => {});
    return window.aside.onStatus(setStatus);
  }, []);

  async function save(s: Scene) {
    await window.aside.upsertScene(s);
    setScenes(await window.aside.listScenes());
    setDraft(null);
  }

  return (
    <div
      className="aside-nodrag"
      style={{
        width,
        // Cap against the viewport directly. Percentage maxHeight on the
        // parent collapses to `none` when the parent has no fixed height,
        // which is what was preventing the inner scroll area from getting
        // a bounded height.
        maxHeight: "calc(100vh - 48px)",
        background: T.surface,
        border: `1px solid ${T.border}`,
        borderRadius: 18,
        boxShadow: T.shadow,
        color: T.fg,
        display: "flex", flexDirection: "column",
        overflow: "hidden",
        transformOrigin: "right bottom",
        animation: "asidePanelIn var(--aside-motion-panel) var(--aside-ease-emphasized) both",
      }}
    >
      <div
        className="aside-drag"
        style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "12px 14px 10px",
          borderBottom: `1px solid ${T.border}`,
        }}
      >
        <span style={{
          width: 18, height: 18, borderRadius: 18,
          background: ORB_GRADIENT,
          boxShadow: "inset 0 0 0 1px " + T.borderHi,
        }} />
        <span style={{ fontWeight: 600, fontSize: 13, color: T.fg }}>Settings</span>
        <span style={{ flex: 1 }} />
        <button
          className="aside-nodrag aside-pressable"
          onClick={onBack}
          title="Back  (esc)"
          style={{
            background: "transparent", border: "none", color: T.fg2,
            cursor: "pointer", fontSize: 12, padding: "4px 6px",
            fontFamily: "'JetBrains Mono', monospace",
            letterSpacing: "0.06em",
          }}
        >← back</button>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "14px 14px 16px" }}>
        {/* status row */}
        {status && (
          <StatusRow status={status} theme={theme} />
        )}

        {/* Metrics */}
        {metrics && <MetricsSection metrics={metrics} theme={theme} />}

        {/* Look */}
        <SectionLabel theme={theme}>Look</SectionLabel>
        <SegRow theme={theme} label="Theme" value={prefs.theme}
          options={[["dark", "Dark"], ["light", "Light"]] as const}
          onChange={(v) => setPrefs({ theme: v as Theme })} />
        <SegRow theme={theme} label="Density" value={prefs.density}
          options={[["compact", "Compact"], ["standard", "Standard"], ["roomy", "Roomy"]] as const}
          onChange={(v) => setPrefs({ density: v as Density })} />
        <SegRow theme={theme} label="Scene palette" value={prefs.sceneMode}
          options={[["vivid", "Vivid"], ["muted", "Muted"]] as const}
          onChange={(v) => setPrefs({ sceneMode: v as SceneMode })} />
        <SegRow theme={theme} label="Auto-stash" value={prefs.autoStash ? "on" : "off"}
          options={[["off", "Off"], ["on", "On"]] as const}
          onChange={(v) => setPrefs({ autoStash: v === "on" })} />

        {/* Goals */}
        <SectionLabel theme={theme}>Goals</SectionLabel>
        <div style={{
          fontSize: 11, color: T.fg3, marginBottom: 6,
          fontFamily: "'JetBrains Mono', monospace",
          letterSpacing: "0.04em",
        }}>
          goals.md in the Aside data directory
        </div>
        <textarea
          value={goals}
          onChange={(e) => setGoals(e.target.value)}
          onBlur={() => window.aside.writeGoals(goals)}
          rows={4}
          placeholder="What you're focused on right now…"
          style={inputStyle(theme)}
        />

        {/* Scenes */}
        <SectionLabel theme={theme}>
          Scenes <span style={{ color: T.fg3, fontWeight: 500 }}>· {scenes.length}</span>
        </SectionLabel>
        {scenes.map((s) => (
          <div key={s.id} style={{
            background: T.panelBg, borderRadius: 10,
            padding: "10px 12px", marginBottom: 8,
            border: `1px solid ${T.border}`,
          }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
            }}>
              <span style={{
                width: 8, height: 8, borderRadius: 8,
                background: s.enabled ? "oklch(0.72 0.155 160)" : T.fg3,
              }} />
              <strong style={{ fontSize: 13, color: T.fg }}>{s.name}</strong>
              <span style={{ flex: 1 }} />
              <button
                className="aside-pressable"
                onClick={() => window.aside.runNow(s.id)}
                title="Run this scene immediately"
                style={miniBtn(theme)}
              >Run</button>
              <button className="aside-pressable" onClick={() => setDraft(s)} style={miniBtn(theme)}>Edit</button>
              <button
                className="aside-pressable"
                onClick={async () => {
                  await window.aside.deleteScene(s.id);
                  setScenes(await window.aside.listScenes());
                }}
                style={miniBtn(theme, true)}
              >×</button>
            </div>
            <div style={{
              fontSize: 11.5, color: T.fg2, marginTop: 6, lineHeight: 1.45,
              display: "-webkit-box",
              WebkitLineClamp: 3, WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}>{s.prompt || <em style={{ color: T.fg3 }}>no prompt set</em>}</div>
            <div style={{
              fontSize: 10, color: T.fg3, marginTop: 6,
              fontFamily: "'JetBrains Mono', monospace",
              letterSpacing: "0.04em",
              display: "flex", gap: 12,
            }}>
              <span>throttle {s.throttleMinutes}m</span>
              <span>cap {s.dailyCap}/day</span>
              {s.extraTools && <span>+{s.extraTools.split(/\s+/).length} tools</span>}
            </div>
          </div>
        ))}
        <button
          className="aside-pressable"
          onClick={() => setDraft({
            id: "", name: "New scene", prompt: "",
            enabled: true, throttleMinutes: 15, dailyCap: 24,
          })}
          style={{
            ...miniBtn(theme), width: "100%", padding: "10px 12px",
            fontSize: 12.5, marginTop: 4,
          }}
        >+ Add scene</button>

        {draft && (
          <div style={{
            background: T.panelBg, border: `1px solid ${T.border}`,
            borderRadius: 10, padding: 12, marginTop: 12,
            display: "flex", flexDirection: "column", gap: 8,
          }}>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Scene name"
              style={inputStyle(theme)}
            />
            <textarea
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
              rows={5}
              placeholder="Prompt: what kind of cards should this scene surface?"
              style={inputStyle(theme)}
            />
            <label style={{
              fontSize: 12, color: T.fg2, display: "flex", gap: 8,
              alignItems: "center",
            }}>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
              />
              enabled
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                className="aside-pressable"
                onClick={() => save(draft.id ? draft : { ...draft, id: "" })}
                style={{
                  flex: 1, background: "oklch(0.72 0.155 280)", color: "#fff",
                  border: "none", borderRadius: 8, padding: "8px 12px",
                  fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                }}
              >Save</button>
              <button className="aside-pressable" onClick={() => setDraft(null)} style={miniBtn(theme)}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusRow({ status, theme }: { status: RecommenderStatus; theme: Theme }) {
  const T = railTheme(theme);
  const ok = status.chronicleDirExists && status.agentBinaryExists && status.chronicleSummaryFresh;
  const okColor = "oklch(0.72 0.155 160)";
  const warnColor = "oklch(0.72 0.155 30)";
  const age = status.chronicleLatestSummaryAgeSec;
  const summaryAge =
    age == null ? "summary —"
    : age < 60 ? `summary ${age}s`
    : `summary ${Math.round(age / 60)}m`;
  return (
    <div style={{
      display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 10,
      alignItems: "center",
      padding: "8px 10px", marginBottom: 14,
      background: T.panelBg, border: `1px solid ${T.border}`,
      borderLeft: `2px solid ${ok ? okColor : warnColor}`,
      borderRadius: 8,
      fontSize: 11, color: T.fg2,
      fontFamily: "'JetBrains Mono', monospace",
      letterSpacing: "0.03em",
    }}>
      <span style={{
        width: 8, height: 8, borderRadius: 8,
        background: ok ? okColor : warnColor,
      }} />
      <span>
        chronicle {status.chronicleDirExists ? "✓" : "✗"} ·
        {" "}agent {status.agentBinaryExists ? "✓" : "✗"} ·
        {" "}{summaryAge}
      </span>
      <span style={{ color: T.fg3 }}>
        {status.lastRoundAt
          ? `${status.lastRoundOk ? "ok" : "no-card"} ${new Date(status.lastRoundAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
          : "—"}
      </span>
    </div>
  );
}

function pct(v: number | null): string {
  return v == null ? "—" : `${Math.round(v * 100)}%`;
}

function MetricsSection({ metrics, theme }: { metrics: RecommenderMetrics; theme: Theme }) {
  const T = railTheme(theme);
  const tw = metrics.thisWeek;
  const lw = metrics.lastWeek;
  const row: React.CSSProperties = {
    display: "flex", justifyContent: "space-between", gap: 8,
    fontSize: 11.5, padding: "3px 0", color: T.fg2,
  };
  const mono: React.CSSProperties = {
    fontFamily: "'JetBrains Mono', monospace",
    fontVariantNumeric: "tabular-nums", color: T.fg,
  };
  return (
    <>
      <SectionLabel theme={theme}>Metrics · last 7d (prior 7d)</SectionLabel>
      <div style={{
        background: T.panelBg, border: `1px solid ${T.border}`,
        borderRadius: 10, padding: "10px 12px", marginBottom: 8,
      }}>
        <div style={{ ...row, fontSize: 12.5 }}>
          <span style={{ color: T.fg, fontWeight: 600 }}>有效打开率</span>
          <span style={mono}>{pct(tw.effectiveOpenRate)} <span style={{ color: T.fg3 }}>({pct(lw.effectiveOpenRate)})</span></span>
        </div>
        <div style={row}><span>打开率</span><span style={mono}>{pct(tw.openRate)} <span style={{ color: T.fg3 }}>({pct(lw.openRate)})</span></span></div>
        <div style={row}><span>dislike 率</span><span style={mono}>{pct(tw.dislikeRate)} <span style={{ color: T.fg3 }}>({pct(lw.dislikeRate)})</span></span></div>
        <div style={row}><span>忽略率</span><span style={mono}>{pct(tw.ignoreRate)} <span style={{ color: T.fg3 }}>({pct(lw.ignoreRate)})</span></span></div>
        <div style={{ ...row, color: T.fg3, fontSize: 10.5 }}>
          <span>卡片 {tw.cards}（上周 {lw.cards}）</span>
          {tw.unknownCoverageOpenedCards > 0 && (
            <span>{tw.unknownCoverageOpenedCards} 次打开无摘要覆盖</span>
          )}
        </div>
      </div>
      {metrics.scenes.length > 0 && (
        <div style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: 10, color: T.fg2, lineHeight: 1.7, marginBottom: 4,
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", color: T.fg3 }}>
            <span>scene · 14d</span><span>cards·open·eff·👎·skip</span>
          </div>
          {metrics.scenes.slice(0, 6).map(s => (
            <div key={s.sceneId} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span style={{
                overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 190,
              }}>{s.sceneName}</span>
              <span>{s.cards}·{s.openedCards}·{s.effectiveOpenedCards}·{s.dislikedCards}·{s.skippedCards}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function SectionLabel({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  const T = railTheme(theme);
  return (
    <div style={{
      fontFamily: "'JetBrains Mono', monospace",
      fontSize: 9.5, letterSpacing: "0.22em",
      textTransform: "uppercase",
      color: T.fg3, fontWeight: 600,
      margin: "16px 0 8px",
    }}>
      {children}
    </div>
  );
}

function SegRow<T extends string>({
  theme, label, value, options, onChange,
}: {
  theme: Theme;
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) {
  const Tc = railTheme(theme);
  return (
    <div style={{
      display: "grid", gridTemplateColumns: "100px 1fr", alignItems: "center",
      marginBottom: 8, gap: 10,
    }}>
      <span style={{ fontSize: 12, color: Tc.fg2 }}>{label}</span>
      <div style={{
        display: "flex",
        background: Tc.panelBg, border: `1px solid ${Tc.border}`,
        borderRadius: 8, padding: 2,
      }}>
        {options.map(([v, lbl]) => (
          <button
            key={v}
            onClick={() => onChange(v)}
            style={{
              flex: 1, padding: "6px 8px",
              background: v === value ? Tc.surfaceSolid : "transparent",
              color: v === value ? Tc.fg : Tc.fg2,
              border: "none",
              boxShadow: v === value ? `0 0 0 1px ${Tc.border}` : "none",
              borderRadius: 6, cursor: "pointer",
              fontSize: 11.5, fontWeight: v === value ? 600 : 500,
              transition: "background 120ms ease, color 120ms ease",
            }}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );
}

function inputStyle(theme: Theme): React.CSSProperties {
  const T = railTheme(theme);
  return {
    width: "100%", boxSizing: "border-box",
    background: T.whyBg, border: `1px solid ${T.border}`,
    color: T.fg,
    fontFamily: "Geist, system-ui, sans-serif",
    fontSize: 12.5, lineHeight: 1.5,
    padding: "8px 10px", borderRadius: 8,
    resize: "vertical",
    outline: "none",
  };
}

function miniBtn(theme: Theme, danger = false): React.CSSProperties {
  const T = railTheme(theme);
  return {
    background: danger ? "oklch(0.72 0.155 30 / 0.15)" : T.whyBg,
    color: danger ? "oklch(0.7 0.16 30)" : T.fg2,
    border: `1px solid ${T.border}`, borderRadius: 6,
    padding: "5px 9px",
    fontFamily: "Geist, system-ui, sans-serif",
    fontSize: 11, fontWeight: 500, cursor: "pointer",
  };
}
