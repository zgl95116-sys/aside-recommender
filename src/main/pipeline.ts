import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AgentResponseCard, Card, Scene, SourceType } from "@shared/types";
import type { SceneStore } from "./sceneStore";
import type { GoalsStore } from "./goalsStore";
import type { FeedbackStore } from "./feedbackStore";
import type { CardStore } from "./cardStore";
import { loadContext, buildPrompt } from "./contextLoader";
import { buildMemoryContext, renderMemoryContext } from "./memoryContext";
import type { PreferenceClaim } from "./preferenceClaims";
import type { RunAgentOpts, RunAgentResult } from "./recommender";
import { isSimilarToAny } from "./titleSimilarity";
import { BAD_TIMING_COOLDOWN_MIN, CURRENT_TASK_URL_COOLDOWN_HOURS } from "./config";

export type PipelineOpts = {
  chronicleDir: string;
  memorySummaryFile: string;
  preferenceProfileFile?: string;
  goalsFile: string;
  scenes: SceneStore;
  goals: GoalsStore;
  feedback: FeedbackStore;
  cards: CardStore;
  runAgent: (opts: RunAgentOpts) => Promise<RunAgentResult>;
  onCard: (card: Card) => void;
  now?: () => Date;
  loadClaims?: () => PreferenceClaim[];
  logger?: (line: string) => void;
};

export type RunOutcome =
  | { kind: "card"; card: Card }
  | { kind: "no-recommendation"; reason: string }
  | { kind: "throttled" }
  | { kind: "dropped-duplicate" }
  | { kind: "dropped-blacklist" }
  | { kind: "agent-failed"; detail: string };

const RESOURCE_SOURCE_TYPES = new Set<SourceType>(["paper", "github", "blog", "news"]);
const DELIVERED_TITLE_DEDUPE_LIMIT = 500;
const DUPLICATE_RETRY_URL_LIMIT = 500;
const DUPLICATE_RETRY_TITLE_LIMIT = 500;

function titleHasBlacklistedToken(title: string, blacklistTitles: string[]): boolean {
  const t = title.trim().toLowerCase();
  return blacklistTitles.some(bt => bt.trim().toLowerCase() === t);
}

function isCurrentTaskScene(scene: Scene): boolean {
  return scene.id === "scene-current-task" || /当前任务|工作流|发布检查|task/i.test(`${scene.name}\n${scene.prompt}`);
}

function isLocalWorkspaceUrl(url: string): boolean {
  if (url.startsWith("file://")) return true;
  try {
    const u = new URL(url);
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1";
  } catch {
    return false;
  }
}

function isBroadWorkEntryUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const path = u.pathname.replace(/\/+$/, "");
    const broadHosts = new Set([
      "docs.google.com",
      "drive.google.com",
      "notion.so",
      "www.notion.so",
      "slack.com",
      "linear.app",
      "github.com",
    ]);
    return (
      broadHosts.has(host)
      && (path === "" || path === "/" || path === "/docs" || path === "/docx" || path === "/base" || path === "/messenger")
    );
  } catch {
    return false;
  }
}

function isPersistentResourceCard(scene: Scene, card: AgentResponseCard): boolean {
  if (isCurrentTaskScene(scene) && (isLocalWorkspaceUrl(card.url) || isBroadWorkEntryUrl(card.url))) return false;
  if (RESOURCE_SOURCE_TYPES.has(card.source_type)) return true;
  if (isCurrentTaskScene(scene)) return false;
  return !isLocalWorkspaceUrl(card.url) && !isBroadWorkEntryUrl(card.url);
}

// A current-task card may reuse a workspace entry URL (localhost / Feishu) only
// after the cooldown has elapsed. Title novelty no longer matters here — back-
// to-back reuse of the same URL with a freshly-worded title was the main source
// of "it keeps pushing the same thing".
function isFreshCurrentTaskUrlCard(scene: Scene, card: AgentResponseCard, urlUsedWithinCooldown: boolean): boolean {
  return (
    isCurrentTaskScene(scene)
    && (isLocalWorkspaceUrl(card.url) || isBroadWorkEntryUrl(card.url))
    && !urlUsedWithinCooldown
  );
}

function duplicateReason(scene: Scene, card: AgentResponseCard, cards: CardStore): string | null {
  const freshCurrentTaskUrlCard = isFreshCurrentTaskUrlCard(
    scene,
    card,
    cards.hasRecentUrl(card.url, CURRENT_TASK_URL_COOLDOWN_HOURS),
  );
  if (isPersistentResourceCard(scene, card)) {
    if (cards.hasResource(card.url)) return "resource already delivered";
    if (isSimilarToAny(card.title, cards.recentTitles(DELIVERED_TITLE_DEDUPE_LIMIT))) {
      return "title is too close to an already delivered card";
    }
  }
  if (cards.hasRecentUrl(card.url, 48) && !freshCurrentTaskUrlCard) {
    return "url delivered within 48h";
  }
  return null;
}

function buildDuplicateRetryPrompt(
  basePrompt: string,
  rejectedUrl: string,
  recentUrls: string[],
  recentTitles: string[],
  reason: string,
): string {
  const blockedUrls = Array.from(new Set([rejectedUrl, ...recentUrls])).map(u => `- ${u}`).join("\n");
  const blockedTitles = Array.from(new Set(recentTitles)).map(t => `- ${t}`).join("\n") || "（暂无）";
  return `${basePrompt}

【系统补充：上一轮输出被丢弃】
你刚才推荐的内容被判定为重复（${reason}）：${rejectedUrl}

请重新输出严格 JSON：
1. 如果这是论文/开源/新闻/竞品/深度文章 scene，必须换一个真实、具体、可访问、此前没有推过的资源。
2. 禁止使用下面这些已推过的 URL，也不要推荐同一论文、同一 GitHub repo、同一新闻/博客的镜像或换标题版本：
${blockedUrls}
3. 禁止推荐标题或主题接近下面这些已推过卡片的内容：
${blockedTitles}
4. 不要给同一资源换标题重推；如果主题已经很接近，也换到一个明显不同的资源。
5. 如果找不到足够相关且未推过的新资源，返回 should_recommend=false。
`;
}

export class Pipeline {
  private inflight = false;
  private lastRunBySceneId = new Map<string, number>();
  private dailyCountBySceneId = new Map<string, { day: string; n: number }>();

  constructor(private opts: PipelineOpts) {
    // Persistence-light: derive throttle state from cards.jsonl so an
      // electron restart doesn't reset the per-scene cooldowns and let the
      // app burn duplicate Codex calls. We only see successful rounds (those
    // that produced a card) here, which is fine — failed rounds shouldn't
    // count against throttle anyway.
    const day = (this.opts.now ? this.opts.now() : new Date()).toISOString().slice(0, 10);
    const all = this.opts.cards.history(500); // newest-first, capped
    for (const c of all) {
      const ts = new Date(c.createdAt).getTime();
      const prev = this.lastRunBySceneId.get(c.sceneId) ?? 0;
      if (ts > prev) this.lastRunBySceneId.set(c.sceneId, ts);
      const cardDay = c.createdAt.slice(0, 10);
      if (cardDay === day) {
        const cur = this.dailyCountBySceneId.get(c.sceneId);
        this.dailyCountBySceneId.set(
          c.sceneId,
          cur && cur.day === day ? { day, n: cur.n + 1 } : { day, n: 1 },
        );
      }
    }
  }

  isInflight() { return this.inflight; }

  /**
   * 时机不对 routing: a bad-timing dislike silences its scene for a while —
   * the content was fine, the moment was not. Never blacklists the topic.
   */
  private badTimingCooledUntil(sceneId: string): number {
    let until = 0;
    for (const f of this.opts.feedback.recent(100)) {
      if (f.action !== "disliked" || f.reasonCode !== "bad-timing" || f.sceneId !== sceneId) continue;
      const t = new Date(f.at).getTime() + BAD_TIMING_COOLDOWN_MIN * 60_000;
      if (t > until) until = t;
    }
    return until;
  }

  /**
   * True if the scene's throttle window or daily cap would currently block a
   * runOnce call (without `ignoreThrottle`). Used by the meta-selector to
   * narrow candidates before paying for a meta Codex call.
   */
  isThrottled(scene: Scene, atMs?: number): boolean {
    const t = atMs ?? (this.opts.now ? this.opts.now().getTime() : Date.now());
    const last = this.lastRunBySceneId.get(scene.id) ?? 0;
    if (t - last < scene.throttleMinutes * 60_000) return true;
    const day = new Date(t).toISOString().slice(0, 10);
    const cap = this.dailyCountBySceneId.get(scene.id);
    if (cap && cap.day === day && cap.n >= scene.dailyCap) return true;
    if (t < this.badTimingCooledUntil(scene.id)) return true;
    return false;
  }

  async runOnce(scene: Scene, triggerFile: string, override?: { ignoreThrottle?: boolean }): Promise<RunOutcome> {
    const now = this.opts.now ? this.opts.now() : new Date();
    const nowMs = now.getTime();
    const log = this.opts.logger ?? (() => {});

    if (!override?.ignoreThrottle) {
      const last = this.lastRunBySceneId.get(scene.id) ?? 0;
      if (nowMs - last < scene.throttleMinutes * 60_000) {
        log(`throttle hit for scene ${scene.id}`);
        return { kind: "throttled" };
      }
      const day = now.toISOString().slice(0, 10);
      const cap = this.dailyCountBySceneId.get(scene.id);
      if (cap && cap.day === day && cap.n >= scene.dailyCap) {
        log(`daily cap hit for scene ${scene.id}`);
        return { kind: "throttled" };
      }
      if (nowMs < this.badTimingCooledUntil(scene.id)) {
        log(`bad-timing cooldown active for scene ${scene.id}`);
        return { kind: "throttled" };
      }
    }

    if (this.inflight) {
      log("globally inflight; dropping");
      return { kind: "throttled" };
    }
    this.inflight = true;
    try {
      const ctx = loadContext({
        chronicleDir: this.opts.chronicleDir,
        memorySummaryFile: this.opts.memorySummaryFile,
        preferenceProfileFile: this.opts.preferenceProfileFile,
        goalsFile: this.opts.goalsFile,
        scene,
        recentFeedback: this.opts.feedback.recent(20),
        recentCardTitles: this.opts.cards.recentTitles(20),
        recentCardUrls: this.opts.cards.recentUrls(30),
        triggerFile,
        lastCardAt: this.opts.cards.history(1)[0]?.createdAt ?? null,
      });
      // Phase 2 wiring: enhance (not replace) the profile blob with the 3-layer
      // memory. NOW + LATELY come from live feedback/summaries; PROFILE fills in
      // once the idle reflection job (Phase 3) starts writing claims.
      const memNowMs = (this.opts.now?.() ?? new Date()).getTime();
      const memText = renderMemoryContext(buildMemoryContext({
        feedback: this.opts.feedback.all(),
        claims: this.opts.loadClaims?.() ?? [],
        recentSummaryText: [ctx.triggerSummary.content, ...ctx.recentSummaries.map(s => s.content)].join("\n"),
        nowMs: memNowMs,
      }), memNowMs);
      ctx.preferenceProfile = [ctx.preferenceProfile, "# 三层记忆 (NOW / LATELY / PROFILE)", memText]
        .filter(Boolean).join("\n\n");
      const prompt = buildPrompt(ctx);
      log(`agent call for scene ${scene.name}, trigger ${path.basename(triggerFile)}`);
      const res = await this.opts.runAgent({
        prompt,
        logger: log,
        extraAllowedTools: scene.extraTools,
      });

      if (res.kind !== "ok") {
        log(`agent not ok: ${res.kind}`);
        return { kind: "agent-failed", detail: res.kind };
      }

      let r = res.response;
      if (!r.should_recommend || !r.card) {
        log(`agent no recommendation: ${r.reasoning.slice(0, 200)}`);
        return { kind: "no-recommendation", reason: r.reasoning };
      }
      let c = r.card;
      const firstDuplicateReason = duplicateReason(scene, c, this.opts.cards);
      if (firstDuplicateReason) {
        const rejectedUrl = c.url;
        log(`duplicate candidate (${firstDuplicateReason}); retrying once with exclusion: ${rejectedUrl}`);
        const retry = await this.opts.runAgent({
          prompt: buildDuplicateRetryPrompt(
            prompt,
            rejectedUrl,
            this.opts.cards.recentUrls(DUPLICATE_RETRY_URL_LIMIT),
            this.opts.cards.recentTitles(DUPLICATE_RETRY_TITLE_LIMIT),
            firstDuplicateReason,
          ),
          logger: log,
          extraAllowedTools: scene.extraTools,
        });
        if (retry.kind !== "ok") {
          log(`duplicate retry not ok: ${retry.kind}`);
          return { kind: "agent-failed", detail: retry.kind };
        }
        r = retry.response;
        if (!r.should_recommend || !r.card) {
          log(`agent no recommendation after duplicate retry: ${r.reasoning.slice(0, 200)}`);
          return { kind: "no-recommendation", reason: r.reasoning };
        }
        c = r.card;
      }
      const finalDuplicateReason = duplicateReason(scene, c, this.opts.cards);
      if (finalDuplicateReason) {
        log(`drop duplicate after retry (${finalDuplicateReason}): ${c.url}`);
        return { kind: "dropped-duplicate" };
      }
      if (this.opts.cards.hasRecentUrl(c.url, 48)) {
        log(`allow current-task url past ${CURRENT_TASK_URL_COOLDOWN_HOURS}h cooldown: ${c.url}`);
      }
      const bl = this.opts.feedback.dislikeBlacklist(7);
      if (bl.urls.includes(c.url)) {
        log(`drop disliked url: ${c.url}`);
        return { kind: "dropped-blacklist" };
      }
      if (titleHasBlacklistedToken(c.title, bl.titles)) {
        log(`drop exact disliked title: ${c.title}`);
        return { kind: "dropped-blacklist" };
      }
      if (isSimilarToAny(c.title, bl.titles)) {
        log(`drop near-duplicate of disliked title: ${c.title}`);
        return { kind: "dropped-blacklist" };
      }

      const card: Card = {
        id: randomUUID(),
        sceneId: scene.id,
        sceneName: scene.name,
        createdAt: now.toISOString(),
        title: c.title, summary: c.summary, url: c.url,
        whyRelevant: c.why_relevant, tags: c.tags, sourceType: c.source_type,
        triggerSummaryFile: path.basename(triggerFile),
        agentReasoning: r.reasoning,
      };
      this.lastRunBySceneId.set(scene.id, nowMs);
      const day = now.toISOString().slice(0, 10);
      const cap = this.dailyCountBySceneId.get(scene.id);
      this.dailyCountBySceneId.set(scene.id, cap && cap.day === day ? { day, n: cap.n + 1 } : { day, n: 1 });
      this.opts.cards.add(card);
      this.opts.onCard(card);
      log(`card delivered: ${card.title}`);
      return { kind: "card", card };
    } finally {
      this.inflight = false;
    }
  }
}
