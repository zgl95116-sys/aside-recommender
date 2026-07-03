import React from "react";
import type { Card } from "../shared/types";
import { railTheme, sceneColor, relTime } from "./theme";
import type { Theme, SceneMode } from "./theme";

export function Preview({
  card, visible, theme, sceneMode, showWhy, width = 320,
}: {
  card: Card | null;
  visible: boolean;
  theme: Theme;
  sceneMode: SceneMode;
  showWhy: boolean;
  /**
   * Deprecated — kept in props for backwards compat with App.tsx but no longer
   * used. Preview now anchors to the window's bottom-right corner (same as
   * the Rail) so it doesn't jump around when cards arrive or hover index
   * changes. The Rail itself is short enough that an above-rail preview
   * would have to track per-tile, which caused the "乱跳" jitter.
   */
  top?: number;
  width?: number;
}) {
  const T = railTheme(theme);
  const accent = card ? sceneColor(card.sceneId, sceneMode) : T.borderHi;

  return (
    <div
      className="aside-region"
      style={{
        position: "fixed",
        right: 88,
        bottom: 24,
        width,
        // Fixed height keeps the Preview's top edge stable across cards with
        // different content lengths — otherwise the bottom-anchored panel
        // jumps up/down when hover sweeps across tiles.
        height: 220,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        background: T.surfaceSolid,
        border: `1px solid ${T.border}`,
        borderLeft: `2px solid ${accent}`,
        borderRadius: 14,
        padding: "14px 16px 14px 14px",
        color: T.fg,
        boxShadow: T.shadow,
        pointerEvents: "none",
        opacity: visible ? 1 : 0,
        transform: visible ? "translateX(0)" : "translateX(8px)",
        // Smooth card appearance without re-running mount keyframes on every
        // tile hover. This removes the translucent afterimage during sweeps.
        transition:
          "opacity var(--aside-motion-fast) var(--aside-ease-standard), " +
          "transform var(--aside-motion-quick) var(--aside-ease-standard), " +
          "border-left-color var(--aside-motion-fast) var(--aside-ease-standard), " +
          "box-shadow var(--aside-motion-fast) var(--aside-ease-standard)",
        transformOrigin: "right bottom",
        willChange: "transform, opacity",
        zIndex: 5,
      }}
    >
      {card && <div style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
      }}>
      <div style={{
        display: "flex", alignItems: "center", gap: 8,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9.5, letterSpacing: "0.18em", textTransform: "uppercase",
        color: accent, fontWeight: 600,
        marginBottom: 8,
      }}>
        <span style={{
          width: 5, height: 5, borderRadius: 5, background: accent,
        }} />
        {card.sceneName}
        <span style={{
          marginLeft: "auto", color: T.fg3,
          letterSpacing: "0.08em", fontWeight: 500,
        }}>
          {relTime(card.createdAt)}
        </span>
      </div>

      <div style={{
        fontSize: 14, fontWeight: 600, lineHeight: 1.3,
        letterSpacing: "-0.01em",
        marginBottom: 8, color: T.fg,
        textWrap: "balance",
        // Clamp title to 2 lines so the fixed Preview height isn't busted.
        display: "-webkit-box",
        WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
        overflow: "hidden",
      }}>
        {card.title}
      </div>

      <div style={{
        fontSize: 12.5, lineHeight: 1.5, color: T.fg2,
        marginBottom: showWhy ? 10 : 8,
        display: "-webkit-box",
        WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
        overflow: "hidden",
      }}>
        {card.summary}
      </div>

      {showWhy && (
        <div style={{
          padding: "8px 10px", background: T.whyBg, borderRadius: 8,
          fontSize: 11.5, lineHeight: 1.5, color: T.fg2,
          display: "flex", gap: 8, alignItems: "flex-start",
          marginBottom: 8,
        }}>
          <span style={{
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 9, fontWeight: 700, letterSpacing: "0.1em",
            color: accent, paddingTop: 2, flexShrink: 0,
          }}>WHY</span>
          <span style={{
            display: "-webkit-box",
            WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}>{card.whyRelevant}</span>
        </div>
      )}

      <div style={{
        display: "flex", justifyContent: "space-between",
        fontSize: 10.5, color: T.fg3,
        fontFamily: "'JetBrains Mono', monospace",
        letterSpacing: "0.04em",
        marginTop: "auto",   // pin footer to bottom of fixed-height card
      }}>
        <span>{hostOf(card.url)}</span>
        <span>click to open ↗</span>
      </div>
      </div>}
    </div>
  );
}

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}
