import React from "react";
import type { Card } from "../shared/types";
import { railTheme, sceneColor, ORB_GRADIENT } from "./theme";
import type { Theme, SceneMode, Density } from "./theme";

const TILE_SIZES: Record<Density, { w: number; h: number; gap: number }> = {
  compact: { w: 36, h: 46, gap: 5 },
  standard: { w: 42, h: 52, gap: 6 },
  roomy: { w: 48, h: 60, gap: 8 },
};

function AsideOrb({
  theme, pulsing, onClick,
}: { theme: Theme; pulsing: boolean; onClick: () => void }) {
  const T = railTheme(theme);
  return (
    <button
      className="aside-pressable"
      onClick={onClick}
      title="Open Aside  (space)"
      style={{
        position: "relative",
        width: 36, height: 36, padding: 0,
        borderRadius: 36, border: "none", cursor: "pointer",
        background: "transparent", flexShrink: 0,
        transform: pulsing ? "translateY(-1px)" : "translateY(0)",
        transition: "transform var(--aside-motion-quick) var(--aside-ease-emphasized)",
      }}
    >
      <span style={{
        position: "absolute", inset: 0, borderRadius: 36,
        background: ORB_GRADIENT,
        opacity: pulsing ? 1 : 0.92,
        transition: "opacity 420ms var(--aside-ease-standard)",
      }} />
      <span style={{
        position: "absolute", inset: 5, borderRadius: 36,
        background: T.surfaceSolid,
        boxShadow: "inset 0 0 0 1px " + T.border,
      }} />
      <span style={{
        position: "absolute", inset: 0, borderRadius: 36,
        boxShadow: pulsing
          ? `inset 0 0 0 1px ${T.borderHi}, 0 0 0 3px oklch(0.72 0.155 280 / 0.14)`
          : `inset 0 0 0 1px ${T.borderHi}`,
        transition: "box-shadow 600ms var(--aside-ease-standard)",
      }} />
    </button>
  );
}

function RailTile({
  card, accent, dim, hovered, focused, just,
  innerRef, theme, density,
  onHover, onLeave, onClick,
}: {
  card: Card;
  accent: string;
  dim: boolean;
  hovered: boolean;
  focused: boolean;
  just: boolean;
  innerRef: (el: HTMLButtonElement | null) => void;
  theme: Theme;
  density: Density;
  onHover: () => void;
  onLeave: () => void;
  onClick: () => void;
}) {
  const T = railTheme(theme);
  const { w, h } = TILE_SIZES[density];
  const accentSoft = sceneColor(card.sceneId).replace(")", " / 0.2)");
  return (
    <button
      ref={innerRef}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onClick}
      title={`${card.sceneName} · ${card.title}`}
      style={{
        position: "relative",
        width: w, height: h, flexShrink: 0,
        background: hovered || focused
          ? `linear-gradient(180deg, ${accentSoft} 0%, ${T.tileBg} 100%)`
          : T.tileBg,
        border: `1px solid ${hovered || focused ? accent + "66" : T.border}`,
        borderRadius: 10,
        cursor: "pointer",
        transform: hovered || focused ? "translateX(-2px)" : "translateX(0)",
        transformOrigin: "center right",
        transition:
          "transform var(--aside-motion-quick) var(--aside-ease-standard), " +
          "opacity var(--aside-motion-fast) var(--aside-ease-standard), " +
          "border-color var(--aside-motion-fast) var(--aside-ease-standard), " +
          "background var(--aside-motion-fast) var(--aside-ease-standard), " +
          "box-shadow var(--aside-motion-standard) var(--aside-ease-standard)",
        willChange: "transform, opacity",
        boxShadow: focused
          ? `inset 0 0 0 1px ${accent}88`
          : "none",
        padding: 0,
        opacity: dim ? 0.55 : 1,
        animation: just ? "asideTileIn 360ms var(--aside-ease-emphasized) both" : undefined,
      }}
    >
      <span style={{
        position: "absolute", top: 8, right: 4, bottom: 8, width: 2,
        background: accent, borderRadius: 2,
        opacity: hovered || focused ? 1 : 0.72,
        transition: "opacity var(--aside-motion-fast) var(--aside-ease-standard)",
      }} />
      <span style={{
        position: "absolute", top: 6, left: 6,
        width: 4, height: 4, borderRadius: 4,
        background: T.fg, opacity: 0.7,
      }} />
      <span style={{
        position: "absolute", inset: 0,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: density === "compact" ? 11 : 13,
        fontWeight: 600, color: T.fg,
      }}>
        {(card.sceneName || "·")[0].toUpperCase()}
      </span>
    </button>
  );
}

export function Rail({
  cards, hoverIndex, focusIndex, justArrivedId,
  theme, density, sceneMode, pulsing, expanded: _expanded,
  onHoverTile, onLeaveTile, onClickTile, onOrbClick, tileRef,
}: {
  cards: Card[];
  hoverIndex: number | null;
  focusIndex: number | null;
  justArrivedId: string | null;
  theme: Theme;
  density: Density;
  sceneMode: SceneMode;
  pulsing: boolean;
  expanded: boolean;
  onHoverTile: (i: number) => void;
  onLeaveTile: (i: number) => void;
  onClickTile: (i: number) => void;
  onOrbClick: () => void;
  tileRef: (i: number, el: HTMLButtonElement | null) => void;
}) {
  const T = railTheme(theme);
  const cap = 8;
  const visible = cards.slice(0, cap);
  const extra = Math.max(0, cards.length - cap);

  return (
    <div
      className="aside-drag"
      style={{
        width: 64, minHeight: 200,
        background: T.surface,
        border: `1px solid ${T.border}`,
        borderRadius: 18,
        padding: density === "compact" ? "12px 0 10px" : "14px 0 12px",
        display: "flex", flexDirection: "column", alignItems: "center",
        gap: density === "compact" ? 6 : 8,
        color: T.fg,
        boxShadow: "none",
        transformOrigin: "right bottom",
        animation: "asideRailIn var(--aside-motion-panel) var(--aside-ease-emphasized) both",
        transition:
          "box-shadow var(--aside-motion-standard) var(--aside-ease-standard), " +
          "border-color var(--aside-motion-standard) var(--aside-ease-standard)",
      }}
    >
      <AsideOrb theme={theme} pulsing={pulsing} onClick={onOrbClick} />

      <span
        className="aside-nodrag"
        style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: 9, color: T.fg3, letterSpacing: "0.12em",
          fontVariantNumeric: "tabular-nums",
          margin: "2px 0 6px",
        }}
      >
        {cards.length.toString().padStart(2, "0")}
      </span>

      <div style={{
        display: "flex", flexDirection: "column",
        gap: TILE_SIZES[density].gap,
        alignItems: "center",
      }}>
        {visible.map((c, i) => (
          <RailTile
            key={c.id}
            innerRef={(el) => tileRef(i, el)}
            card={c}
            accent={sceneColor(c.sceneId, sceneMode)}
            dim={hoverIndex != null && hoverIndex !== i && focusIndex !== i}
            hovered={hoverIndex === i}
            focused={focusIndex === i}
            just={c.id === justArrivedId}
            theme={theme}
            density={density}
            onHover={() => onHoverTile(i)}
            onLeave={() => onLeaveTile(i)}
            onClick={() => onClickTile(i)}
          />
        ))}
        {extra > 0 && (
          <span
            className="aside-nodrag"
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10, color: T.fg3, marginTop: 4,
            }}
          >
            +{extra}
          </span>
        )}
        {visible.length === 0 && (
          <div style={{
            width: 36, padding: "8px 0", textAlign: "center",
            color: T.fg3, fontFamily: "'JetBrains Mono', monospace",
            fontSize: 10, lineHeight: 1.6, letterSpacing: "0.04em",
          }}>
            waiting<br />for next<br />tick
          </div>
        )}
      </div>

      <div style={{ flex: 1, minHeight: 8 }} />
      <span style={{
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 8, color: T.fg3,
        writingMode: "vertical-rl", letterSpacing: "0.32em",
        textTransform: "uppercase", marginTop: 12, paddingBottom: 4,
      }}>
        aside
      </span>
    </div>
  );
}
