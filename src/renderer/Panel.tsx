import React, { useEffect, useRef, useState } from "react";
import type { Card, DislikeReasonCode } from "../shared/types";
import { railTheme, sceneColor, relTime, ORB_GRADIENT } from "./theme";
import type { Theme, SceneMode } from "./theme";
import { askChat, cancelChat, loadChat, useChat } from "./chatState";

// One-tap dislike reasons (roadmap 1.4). Labels stay local to the renderer —
// @shared/types is type-only territory.
const DISLIKE_REASONS: readonly (readonly [DislikeReasonCode, string])[] = [
  ["duplicate", "重复了"], ["irrelevant", "不相关"], ["bad-timing", "时机不对"], ["too-generic", "太空泛"],
];

export function Panel({
  cards, focusIndex, theme, sceneMode, width = 380,
  exiting = false,
  onSelectIndex, onOpen, onSkip, onDislike, onCollapse, onOpenSettings,
}: {
  cards: Card[];
  focusIndex: number;
  theme: Theme;
  sceneMode: SceneMode;
  width?: number;
  exiting?: boolean;
  onSelectIndex: (i: number) => void;
  onOpen: (c: Card) => void;
  onSkip: (c: Card) => void;
  onDislike: (c: Card, reason?: string, reasonCode?: DislikeReasonCode) => void;
  onCollapse: () => void;
  onOpenSettings: () => void;
}) {
  const T = railTheme(theme);
  const focused = cards[focusIndex];
  const others = cards.map((c, i) => ({ c, i })).filter(({ i }) => i !== focusIndex);

  return (
    <div
      className="aside-nodrag"
      style={{
        width,
        maxHeight: "calc(100vh - 48px)",
        background: T.surface,
        border: `1px solid ${T.border}`,
        borderRadius: 18,
        boxShadow: T.shadow,
        color: T.fg,
        display: "flex", flexDirection: "column",
        overflow: "hidden",
        transformOrigin: "right bottom",
        pointerEvents: exiting ? "none" : undefined,
        animation: exiting
          ? "asidePanelOut var(--aside-motion-out) var(--aside-ease-exit) both"
          : "asidePanelIn var(--aside-motion-panel) var(--aside-ease-emphasized) both",
      }}
    >
      <PanelHeader
        theme={theme}
        unread={cards.length}
        onCollapse={onCollapse}
        onOpenSettings={onOpenSettings}
      />

      <div style={{ flex: 1, overflow: "auto", scrollbarWidth: "auto" }}>
        {focused && (
          <FocusedCard
            card={focused}
            theme={theme} sceneMode={sceneMode}
            onOpen={() => onOpen(focused)}
            onSkip={() => onSkip(focused)}
            onDislike={(reason, reasonCode) => onDislike(focused, reason, reasonCode)}
          />
        )}

        {others.length > 0 && (
          <>
            <div style={{
              padding: "6px 16px 4px",
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 9.5, letterSpacing: "0.18em",
              textTransform: "uppercase",
              color: T.fg3, fontWeight: 600,
            }}>
              also waiting · {others.length}
            </div>
            <div style={{ paddingBottom: 8 }}>
              {others.map(({ c, i }) => (
                <StackRow
                  key={c.id}
                  card={c}
                  theme={theme} sceneMode={sceneMode}
                  onClick={() => onSelectIndex(i)}
                />
              ))}
            </div>
          </>
        )}

        {cards.length === 0 && (
          <div style={{
            padding: "32px 20px", color: T.fg2,
            fontSize: 13, lineHeight: 1.55, textAlign: "center",
          }}>
            <div style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10, letterSpacing: "0.2em",
              textTransform: "uppercase", color: T.fg3, marginBottom: 8,
            }}>
              all caught up
            </div>
            Nothing new since the last summary tick. Aside will surface a card
            here the next time one of your scenes wakes up.
          </div>
        )}
      </div>

      <div style={{
        padding: "8px 14px",
        borderTop: `1px solid ${T.border}`,
        background: T.footerBg,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9.5, color: T.fg3, letterSpacing: "0.06em",
        display: "flex", gap: 10, flexWrap: "wrap",
      }}>
        <span><Kbd>↵</Kbd>open</span>
        <span><Kbd>j</Kbd><Kbd>k</Kbd>nav</span>
        <span><Kbd>d</Kbd>skip</span>
        <span><Kbd>esc</Kbd>close</span>
      </div>
    </div>
  );
}

function PanelHeader({
  theme, unread, onCollapse, onOpenSettings,
}: {
  theme: Theme;
  unread: number;
  onCollapse: () => void;
  onOpenSettings: () => void;
}) {
  const T = railTheme(theme);
  return (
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
      <span style={{ fontWeight: 600, fontSize: 13, color: T.fg }}>OpenAside</span>
      <span style={{
        fontSize: 11, color: T.fg3,
        fontFamily: "'JetBrains Mono', monospace",
        letterSpacing: "0.04em",
      }}>
        {unread} pending
      </span>
      <span style={{ flex: 1 }} />
      <button
        className="aside-nodrag aside-pressable"
        onClick={onOpenSettings}
        title="Settings"
        style={{
          background: "transparent", border: "none", color: T.fg2,
          cursor: "pointer", fontSize: 14, padding: 4,
        }}
      >⚙</button>
      <button
        className="aside-nodrag aside-pressable"
        onClick={onCollapse}
        title="Collapse  (esc)"
        style={{
          background: "transparent", border: "none", color: T.fg2,
          cursor: "pointer", fontSize: 16, padding: 4, lineHeight: 1,
        }}
      >›</button>
    </div>
  );
}

function FocusedCard({
  card, theme, sceneMode, onOpen, onSkip, onDislike,
}: {
  card: Card;
  theme: Theme;
  sceneMode: SceneMode;
  onOpen: () => void;
  onSkip: () => void;
  onDislike: (reason?: string, reasonCode?: DislikeReasonCode) => void;
}) {
  const T = railTheme(theme);
  const accent = sceneColor(card.sceneId, sceneMode);
  const [dislikeStage, setDislikeStage] = useState<"idle" | "choosing" | "text">("idle");
  const [reason, setReason] = useState("");

  return (
    <div style={{
      padding: "16px 16px 14px",
      borderLeft: `3px solid ${accent}`,
      background: T.panelBg,
      margin: "12px 12px 8px",
      borderRadius: 12,
      transformOrigin: "center bottom",
      transition:
        "border-left-color var(--aside-motion-fast) var(--aside-ease-standard), " +
        "background var(--aside-motion-fast) var(--aside-ease-standard)",
    }}>
      <div style={{
        display: "flex", alignItems: "center", gap: 8,
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9.5, letterSpacing: "0.18em", textTransform: "uppercase",
        color: accent, fontWeight: 600,
        marginBottom: 10,
      }}>
        <span style={{
          width: 5, height: 5, borderRadius: 5, background: accent,
        }} />
        {card.sceneName}
        <span style={{
          marginLeft: "auto", color: T.fg3, fontWeight: 500,
          letterSpacing: "0.08em",
        }}>
          {relTime(card.createdAt)} · {card.sourceType}
        </span>
      </div>

      <div style={{
        fontSize: 16, fontWeight: 600, lineHeight: 1.28,
        letterSpacing: "-0.012em", marginBottom: 10,
        color: T.fg, textWrap: "balance",
      }}>
        {card.title}
      </div>

      <div style={{
        fontSize: 13, lineHeight: 1.5, color: T.fg2, marginBottom: 12,
      }}>
        {card.summary}
      </div>

      <div style={{
        padding: "10px 12px", background: T.whyBg, borderRadius: 8,
        fontSize: 11.5, lineHeight: 1.5, color: T.fg2,
        display: "flex", gap: 10, alignItems: "flex-start",
        marginBottom: 12,
      }}>
        <span style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: 9.5, fontWeight: 700, letterSpacing: "0.12em",
          color: accent, paddingTop: 2, flexShrink: 0,
        }}>WHY</span>
        <span>{card.whyRelevant}</span>
      </div>

      <div style={{
        fontSize: 11, color: T.fg3, marginBottom: 12,
        fontFamily: "'JetBrains Mono', monospace",
        display: "flex", gap: 8, flexWrap: "wrap",
      }}>
        <span>{hostOf(card.url)}</span>
        {card.tags.map(t => <span key={t} style={{ color: T.fg3 }}>#{t}</span>)}
      </div>

      {dislikeStage === "idle" && (
        <div style={{ display: "flex", gap: 6 }}>
          <button className="aside-pressable" onClick={onOpen} style={{
            flex: 1, background: accent, color: "#fff",
            border: "none", borderRadius: 8, padding: "9px 14px",
            fontFamily: "Geist, system-ui, sans-serif",
            fontSize: 12.5, fontWeight: 600, cursor: "pointer",
          }}>
            Open <span style={{ opacity: 0.75 }}>↩</span>
          </button>
          <button className="aside-pressable" onClick={onSkip} title="Skip  (d)" style={ghostBtn(theme)}>
            Skip
          </button>
          <button className="aside-pressable" onClick={() => setDislikeStage("choosing")} title="Dislike" style={ghostBtn(theme)}>
            👎
          </button>
        </div>
      )}
      {dislikeStage === "choosing" && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {DISLIKE_REASONS.map(([code, label]) => (
            <button
              key={code}
              className="aside-pressable"
              style={ghostBtn(theme)}
              onClick={() => { onDislike(undefined, code); setDislikeStage("idle"); }}
            >{label}</button>
          ))}
          <button className="aside-pressable" style={ghostBtn(theme)} onClick={() => setDislikeStage("text")}>
            其他…
          </button>
          <button className="aside-pressable" style={ghostBtn(theme)} onClick={() => setDislikeStage("idle")}>
            取消
          </button>
        </div>
      )}
      {dislikeStage === "text" && (
        <div style={{ display: "flex", gap: 6 }}>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why not? (optional)"
            autoFocus
            style={{
              flex: 1,
              background: T.whyBg,
              border: `1px solid ${T.border}`,
              borderRadius: 8, padding: "9px 12px",
              fontFamily: "Geist, system-ui, sans-serif",
              fontSize: 12.5, color: T.fg, outline: "none",
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { onDislike(reason || undefined); setDislikeStage("idle"); setReason(""); }
              if (e.key === "Escape") { setDislikeStage("choosing"); }
            }}
          />
          <button
            className="aside-pressable"
            onClick={() => { onDislike(reason || undefined); setDislikeStage("idle"); setReason(""); }}
            style={{
              background: accent, color: "#fff",
              border: "none", borderRadius: 8, padding: "9px 14px",
              fontFamily: "Geist, system-ui, sans-serif",
              fontSize: 12.5, fontWeight: 600, cursor: "pointer",
            }}
          >
            Submit
          </button>
        </div>
      )}
      <ChatSection key={card.id} card={card} theme={theme} accent={accent} />
    </div>
  );
}

function StackRow({
  card, theme, sceneMode, onClick,
}: {
  card: Card;
  theme: Theme;
  sceneMode: SceneMode;
  onClick: () => void;
}) {
  const T = railTheme(theme);
  const accent = sceneColor(card.sceneId, sceneMode);
  return (
    <button
      onClick={onClick}
      style={{
        display: "grid",
        gridTemplateColumns: "auto 1fr auto", gap: 10,
        alignItems: "center", width: "100%", textAlign: "left",
        padding: "10px 14px 10px 12px",
        background: "transparent", border: "none",
        borderLeft: "2px solid transparent",
        cursor: "pointer",
        fontFamily: "Geist, system-ui, sans-serif",
        color: T.fg,
        transform: "translateX(0)",
        transformOrigin: "right center",
        willChange: "transform",
        transition:
          "transform var(--aside-motion-quick) var(--aside-ease-standard), " +
          "background var(--aside-motion-fast) var(--aside-ease-standard), " +
          "border-color var(--aside-motion-fast) var(--aside-ease-standard)",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = T.panelBg;
        (e.currentTarget as HTMLButtonElement).style.borderLeftColor = accent;
        (e.currentTarget as HTMLButtonElement).style.transform = "translateX(-2px)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLButtonElement).style.background = "transparent";
        (e.currentTarget as HTMLButtonElement).style.borderLeftColor = "transparent";
        (e.currentTarget as HTMLButtonElement).style.transform = "translateX(0)";
      }}
    >
      <span style={{
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase",
        color: accent, fontWeight: 600, width: 50,
      }}>{card.sceneName}</span>
      <span style={{
        fontSize: 12.5, lineHeight: 1.3,
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
      }}>{card.title}</span>
      <span style={{
        fontSize: 10, color: T.fg3,
        fontFamily: "'JetBrains Mono', monospace",
      }}>
        {relTime(card.createdAt)}
      </span>
    </button>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span style={{
      display: "inline-block",
      padding: "0 5px", marginRight: 4,
      borderRadius: 3,
      border: "1px solid currentColor",
      lineHeight: 1.4, opacity: 0.85,
    }}>
      {children}
    </span>
  );
}

function ghostBtn(theme: Theme): React.CSSProperties {
  const T = railTheme(theme);
  return {
    background: T.whyBg, color: T.fg2,
    border: `1px solid ${T.border}`, borderRadius: 8,
    padding: "9px 12px",
    fontFamily: "Geist, system-ui, sans-serif",
    fontSize: 12.5, fontWeight: 500, cursor: "pointer",
  };
}

function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}

function ChatSection({ card, theme, accent }: { card: Card; theme: Theme; accent: string }) {
  const T = railTheme(theme);
  const chat = useChat(card.id);
  const [draft, setDraft] = useState("");
  const [, tick] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => { loadChat(card.id); }, [card.id]);

  // elapsed-seconds ticker while a question is in flight
  useEffect(() => {
    if (!chat.pending) return;
    const t = window.setInterval(() => tick(n => n + 1), 1000);
    return () => window.clearInterval(t);
  }, [chat.pending]);

  // pin the list to the newest message
  const hasPending = Boolean(chat.pending);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.turns.length, hasPending]);

  const send = () => {
    const q = draft.trim();
    if (!q || chat.pending) return;
    askChat(card.id, q);
    setDraft("");
  };
  const elapsedSec = chat.pending ? Math.round((Date.now() - chat.pending.startedAt) / 1000) : 0;

  return (
    <div style={{ marginTop: 12, borderTop: `1px solid ${T.border}`, paddingTop: 10 }}>
      {(chat.turns.length > 0 || chat.pending || chat.error) && (
        <div ref={listRef} style={{
          maxHeight: 240, overflowY: "auto",
          display: "flex", flexDirection: "column", gap: 8, marginBottom: 8,
        }}>
          {chat.turns.map((t, i) => t.role === "user" ? (
            <div key={i} style={{
              alignSelf: "flex-end", maxWidth: "88%",
              background: T.whyBg, border: `1px solid ${T.border}`,
              borderRadius: 10, padding: "6px 10px",
              fontSize: 12, lineHeight: 1.5, color: T.fg,
              whiteSpace: "pre-wrap", overflowWrap: "anywhere",
            }}>{t.text}</div>
          ) : (
            <div key={i} style={{
              alignSelf: "stretch",
              fontSize: 12.5, lineHeight: 1.55, color: T.fg2,
              whiteSpace: "pre-wrap", overflowWrap: "anywhere",
            }}><Linkified text={t.text} color={accent} /></div>
          ))}
          {chat.pending && (
            <div style={{
              display: "flex", alignItems: "center", gap: 8,
              fontSize: 11.5, color: T.fg3,
              fontFamily: "'JetBrains Mono', monospace",
            }}>
              <span>正在问 codex… {elapsedSec}s</span>
              <button className="aside-pressable" onClick={() => cancelChat(card.id)} style={{
                background: "transparent", border: `1px solid ${T.border}`, borderRadius: 6,
                color: T.fg3, fontSize: 10.5, padding: "2px 8px", cursor: "pointer",
              }}>取消</button>
            </div>
          )}
          {chat.error && !chat.pending && (
            <div style={{ fontSize: 11.5, color: "#e5484d", display: "flex", gap: 8, alignItems: "center" }}>
              <span>{chat.error}</span>
            </div>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: 6 }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={chat.turns.length ? "继续追问…" : "就这张卡追问点什么…"}
          rows={1}
          style={{
            flex: 1, resize: "none",
            background: T.whyBg, border: `1px solid ${T.border}`,
            borderRadius: 8, padding: "8px 10px",
            fontFamily: "Geist, system-ui, sans-serif",
            fontSize: 12.5, color: T.fg, outline: "none", lineHeight: 1.4,
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
          }}
        />
        <button
          className="aside-pressable"
          onClick={send}
          disabled={Boolean(chat.pending) || !draft.trim()}
          style={{
            background: chat.pending || !draft.trim() ? T.whyBg : accent,
            color: chat.pending || !draft.trim() ? T.fg3 : "#fff",
            border: "none", borderRadius: 8, padding: "8px 12px",
            fontFamily: "Geist, system-ui, sans-serif",
            fontSize: 12.5, fontWeight: 600,
            cursor: chat.pending || !draft.trim() ? "default" : "pointer",
          }}
        >问</button>
      </div>
    </div>
  );
}

// Plain-text rendering with clickable URLs. Links must go through link:open
// (shell.openExternal) — a real <a href> would navigate the overlay window.
const URL_SPLIT_RE = /(https?:\/\/[^\s)>\]]+)/g;

function Linkified({ text, color }: { text: string; color: string }) {
  const parts = text.split(URL_SPLIT_RE);
  return (
    <>
      {parts.map((p, i) => i % 2 === 1 ? (
        <a
          key={i}
          href="#"
          style={{ color, textDecoration: "underline", overflowWrap: "anywhere" }}
          onClick={(e) => { e.preventDefault(); window.aside.openUrl(p).catch(() => {}); }}
        >{p}</a>
      ) : (
        <React.Fragment key={i}>{p}</React.Fragment>
      ))}
    </>
  );
}
