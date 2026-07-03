// All Codex prompt templates live here. Edit this file to iterate on prompt
// wording without touching wiring code. Inputs are plain data — no I/O.

import type { ContextBundle } from "@shared/types";
import type { MetaSelectorOpts } from "./metaSelector";
import type { ChatContext } from "./chatContext";
import { META_DEFAULT_MAX_FIRE, SILENCE_HIGH_MIN, SILENCE_NORMAL_MIN } from "./config";

// ─── Helpers ────────────────────────────────────────────────────────────────

function nowLocalCN(): string {
  return new Date().toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
}

// ─── Card recommendation prompt ─────────────────────────────────────────────

// CN labels for dislike reason codes. Local on purpose: @shared/types must
// stay type-only importable (vite-node scripts have no alias config).
const DISLIKE_REASON_LABELS: Record<string, string> = {
  duplicate: "重复了", irrelevant: "不相关", "bad-timing": "时机不对", "too-generic": "太空泛",
};

// Card text is Chinese by default (the prompt below is tuned in Chinese).
// ASIDE_OUTPUT_LANG appends an override so cards come out in another language
// without forking the prompt.
function outputLangOverride(): string {
  const lang = process.env.ASIDE_OUTPUT_LANG?.trim();
  if (!lang || lang.toLowerCase() === "zh") return "";
  return `\n\nOutput language: ${lang}. Write the card's title, summary, and why_relevant in ${lang}, overriding the Chinese wording above. Keep lengths roughly equivalent to the stated character limits.`;
}

export function buildPrompt(ctx: ContextBundle): string {
  const fbLines = ctx.recentFeedback.length
    ? ctx.recentFeedback.map(f => {
        const verb = f.action; // "opened" | "disliked" | "skipped" — render verbatim
        const code = f.reasonCode ? `[${DISLIKE_REASON_LABELS[f.reasonCode] ?? f.reasonCode}]` : "";
        const reason = f.reason ? `（原因: ${f.reason}）` : "";
        return `- ${verb}${code}: ${f.cardSnapshot.title}${reason}`;
      }).join("\n")
    : "（暂无反馈）";

  const recentSummariesSection = ctx.recentSummaries.length
    ? ctx.recentSummaries.map(s => `--- ${s.file} ---\n${s.content}`).join("\n\n")
    : "（无近期摘要）";
  const pendingSummariesSection = ctx.pendingSummaries.length
    ? ctx.pendingSummaries.map(s => `--- ${s.file} ---\n${s.content}`).join("\n\n")
    : "（无未服务摘要）";

  const recentTitles = ctx.recentCardTitles.length
    ? ctx.recentCardTitles.map(t => `- ${t}`).join("\n")
    : "（暂无）";
  const recentUrls = ctx.recentCardUrls.length
    ? ctx.recentCardUrls.map(u => `- ${u}`).join("\n")
    : "（暂无）";

  const nowLocal = nowLocalCN();
  const nowIsoUtc = new Date().toISOString();

  return `你是 Aside，一个屏幕记忆驱动的主动推荐 agent。

【⏰ 现在的真实时间】
本地（Asia/Shanghai）: ${nowLocal}
UTC ISO: ${nowIsoUtc}

⚠️ chronicle 摘要文件名里的时间戳是 **UTC**，比本地时间晚 8 小时。
所有"刚刚发生 / 未来 / 已过去"的判断必须以本地时间为准。
**不要**把 chronicle 时间戳当作"现在"。

【用户长期画像（来自 chronicle memory_summary）】
${ctx.longTermProfile || "（暂无画像，仅按 goals 和 scene 推断）"}

【Aside 推荐偏好画像（来自 open / dislike / dwell 信号，短期常更新）】
${ctx.preferenceProfile || "（暂无偏好画像；优先按显式反馈和 scene 推断）"}

【用户当前显式目标（goals.md）】
${ctx.explicitGoals || "（未设定，仅按画像和 scene 推断）"}

【最近 1 小时屏幕活动摘要（按时间序）】
${recentSummariesSection}

【上次成功出卡后尚未服务的屏幕记忆】
这些 summary 可能没有单独触发出卡。生成推荐时要把它们当作仍然有效的上下文，不要只看最新 10 分钟。
${pendingSummariesSection}

【最新 10 分钟摘要（即触发器）】
--- ${ctx.triggerSummary.file} ---
${ctx.triggerSummary.content}

【当前 scene】
名称: ${ctx.scene.name}
方向: ${ctx.scene.prompt}

【最近的反馈样本（最多 20 条，给你校准品味）】
${fbLines}

【最近已经推过的卡片标题（避免重复）】
${recentTitles}

【最近已经推过的卡片 URL（避免重复资源）】
${recentUrls}

任务：
1. 判断"现在"是否值得给用户推一张和该 scene 匹配的卡片。
   如果触发摘要的主题和用户画像/目标/scene 几乎不沾边，should_recommend=false，reasoning 一句解释。
2. 如果 scene 是论文/开源/新闻/竞品/深度文章，调用 WebSearch / WebFetch 搜出一个具体的、真实存在的、URL 可访问的资源
   （论文、GitHub、博客、技术报告等），不要编造。
   如果 scene 明确是“当前任务助攻 / 工作流助攻 / 发布检查”一类，则不要硬搜外部内容；直接基于屏幕记忆给一张下一步/checklist/风险提醒卡。
   这类卡片是用户主动点开的边缘卡，不是弹窗；只要能给出具体下一步，就不要因为“正在写代码/深度工作”而拒绝。
   这类任务助攻卡必须足够具体：summary 至少包含 3 个可执行检查点和 1 个容易遗漏的风险点；不要只写“确认信息、检查状态、完成收尾”这类空泛提醒。
   这类任务助攻卡的 url 不要使用泛首页或已被 dislike 的入口。
   如果能判断工作入口，使用更具体的 URL：当前文档、issue/PR、项目页、日历项、聊天线程、localhost 或 file://。
   如果是本地项目/代码/页面调试任务，优先使用摘要里出现的 localhost / file URL。
   只有既无法判断入口、又只能给出泛泛 checklist 时，should_recommend=false。
3. 卡片必须挂钩到画像/目标/最近摘要中的具体内容，在 why_relevant 里点出来。
4. 避开"最近反馈"中 disliked 过的 title / 主题。
5. 避免重复推荐"最近已经推过的卡片标题"。
6. 如果 scene 是论文/开源/新闻/竞品/深度文章，必须避开"最近已经推过的卡片 URL"；不要给同一个资源换标题重推。
   如果 scene 是“当前任务助攻”，可以复用 localhost、file://、文档、issue/PR、项目页或聊天线程这类工作入口，但标题和 checklist 必须明显不同。
7. 默认保持推荐多样性。除非当前 scene 明确要求 eval/benchmark，外部资源优先模型/产品/Agent/端侧/多模态的前沿进展、发布、开源项目和真实应用；不要把每张新闻/文章都收束成评测方法论。

输出严格 JSON，**不要 markdown fence**，schema:
{
  "should_recommend": boolean,
  "reasoning": string,
  "card": null | {
    "title": string,                     // <= 40 字中文
    "summary": string,                   // 2-3 句中文，<= 120 字总长
    "url": string,
    "why_relevant": string,              // **一句**中文，<= 35 字，指明挂钩到画像/目标/最近摘要的哪条；不要展开论证
    "tags": string[],
    "source_type": "paper" | "github" | "blog" | "news" | "other"
  }
}${outputLangOverride()}`;
}

// ─── Meta-selector prompt ───────────────────────────────────────────────────

export function buildMetaPrompt(opts: MetaSelectorOpts): string {
  const recentCardsLines = opts.recentCards.length
    ? opts.recentCards.map(c => {
        const source = c.sourceType ? `/${c.sourceType}` : "";
        const tags = c.tags?.length ? ` tags=${c.tags.slice(0, 4).join(",")}` : "";
        return `- ${c.at.slice(11, 16)} [${c.sceneName}${source}] ${c.title}${tags}`;
      }).join("\n")
    : "（暂无）";
  const sceneList = opts.candidates.map(s =>
    `- id=${s.id} | name=${s.name} | prompt=${s.prompt.slice(0, 240)}${s.prompt.length > 240 ? "…" : ""}`
  ).join("\n");
  const max = opts.maxFire ?? META_DEFAULT_MAX_FIRE;

  // Compute minutes since the last card actually shown to the user. Aside cards
  // are passive and click-to-open, so the threshold should be lighter than a
  // notification that steals focus.
  let silenceLine = "（暂无最近一张卡）";
  let pressure: "low" | "normal" | "high" = "low";
  if (opts.lastCardAt) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(opts.lastCardAt).getTime()) / 60_000));
    silenceLine = `距上一张卡已 ${mins} 分钟`;
    if (mins >= SILENCE_HIGH_MIN) pressure = "high";
    else if (mins >= SILENCE_NORMAL_MIN) pressure = "normal";
    else pressure = "low";
  } else {
    pressure = "normal"; // never pushed before — should try at least once
  }

  const pressureGuidance =
    pressure === "high"
      ? `**沉默压力 HIGH**：距上一张卡 ≥${SILENCE_HIGH_MIN}min，应该 fire 1 张（除非用户正在开会/演示/明显不适合看任何卡）。不要再用『最近 5 张已饱和』作为不推的理由。`
      : pressure === "normal"
      ? `**沉默压力 NORMAL**：距上一张卡 ≥${SILENCE_NORMAL_MIN}min，倾向 fire 1。普通写代码/写文档/协调工作时也可以轻量推一张。`
      : `**沉默压力 LOW**：${SILENCE_NORMAL_MIN}min 内刚推过卡，可以更保守，但如果当前上下文非常相关仍可 fire 1。`;

  const nowLocal = nowLocalCN();

  return `你是 Aside 的 meta-决策器。基于当前用户状态，从下面候选 scene 中选 0-${max} 个最值得"现在"推送。

【⏰ 现在的真实时间】
本地（Asia/Shanghai）: ${nowLocal}
chronicle 摘要文件名是 UTC（晚 8 小时），不要混淆。

【用户长期画像】
${opts.longTermProfile || "（无）"}

【Aside 推荐偏好画像】
${opts.preferenceProfile || "（无）"}

【用户显式目标 goals.md】
${opts.goals || "（未设定）"}

【上次成功出卡后积累的屏幕摘要（按时间序，已截断）】
这些内容可能因为前几轮 fire=[] 没有被服务。不要只看最新 10 分钟，要综合这些未服务上下文判断是否该补一张。
${opts.recentSummariesTail || "（无）"}

【最新触发摘要（即刚刚发生）】
${opts.triggerSummary}

【最近 5 张已推卡（避免与之重叠/堆叠）】
${recentCardsLines}

【沉默状态】
${silenceLine}

【候选 scenes（已经过 throttle 过滤）】
${sceneList}

判断原则：
1. **当前这一刻**用户在做什么？最需要哪类信号？
2. Aside 是屏幕边缘的被动卡片，用户需要主动点开才消费；它不像弹窗，不要过度担心“打断”。默认可以轻量提示。
3. 已推过最近 5 张里如果某 scene 已经覆盖了**近 20 分钟内**的同一主题/同一 URL，跳过；超过 20 分钟或主题明显不同就不算饱和。
4. 只有用户正在 Feishu/Zoom 视频会议、屏幕分享/演示、或明显连续输入紧急消息时才 fire=[]。普通写代码、读文档、做页面、协调工作不应自动禁止推送。
5. ${pressureGuidance}
6. 如果当前上下文是在改本地项目 / localhost 页面 / UI 动效 / 推荐逻辑，且候选里有“当前任务助攻”或 current-task helper，优先 fire 它；不要用“深度工作态”作为 fire=[] 的理由。
7. 如果两个 scene 互补可以同时选，但 maxFire=${max}。
8. 若最近卡片或当前摘要里反复出现“评测/eval/benchmark/judge/rubric/打标/测试集”，优先补一张非评测的 AI 前沿新闻、产品动态或开源项目；除非用户此刻正在处理必须马上完成的评测任务，不要继续 fire 以评测方法论/benchmark 为主的 scene。
9. “新闻推荐 / 产品 / 竞品 / 开源项目 / AI前沿”这类 scene 在评测密集窗口里有配比优先权；论文/深度文章如果也偏 benchmark，应让位给更前沿的发布、产品化、模型能力或工具链进展。

返回严格 JSON（不要 fence）：
{
  "reasoning": "<= 100 字解释为什么这样选",
  "fire": ["scene-id-1", "scene-id-2"]   // 0-${max} 个，按重要性排序，必须是上面候选里的 id
}
`;
}

// ─── Card chat prompts ──────────────────────────────────────────────────────

export function buildChatFirstPrompt(ctx: ChatContext, question: string, priorTranscript?: string): string {
  const c = ctx.card;
  const reasoning = c.agentReasoning?.trim() || c.whyRelevant;
  const trigger = ctx.triggerSummary
    ? `--- ${ctx.triggerSummary.file} ---\n${ctx.triggerSummary.content}`
    : "（原始触发摘要已过期，已被清理；请依赖下面的近期摘要判断用户处境）";
  const recents = ctx.recentSummaries.length
    ? ctx.recentSummaries.map(s => `--- ${s.file} ---\n${s.content}`).join("\n\n")
    : "（无近期摘要）";
  const transcriptSection = priorTranscript
    ? `\n【此前的对话（原会话中断，以下是已发生的问答，继续接着聊）】\n${priorTranscript}\n`
    : "";

  return `你是 Aside 的卡片追问助手。Aside 是屏幕记忆驱动的主动推荐 agent，刚给用户推了一张卡片，用户现在想基于这张卡追问延展。这是多轮对话的第一条消息：后续问题会通过同一会话继续发给你。

【⏰ 现在的真实时间】
本地（Asia/Shanghai）: ${nowLocalCN()}

【被追问的卡片】
标题: ${c.title}
内容: ${c.summary}
链接: ${c.url}
场景: ${c.sceneName}
标签: ${c.tags.join(", ") || "（无）"}
推荐时间: ${c.createdAt}

【当时为什么推这张卡】
${reasoning}

【推荐这张卡时用户在做什么（触发摘要）】
${trigger}

【用户最近的屏幕活动摘要】
${recents}

【用户的三层记忆】
${ctx.memoryText}

【用户长期画像】
${ctx.longTermProfile || "（暂无）"}

【用户显式目标（goals.md）】
${ctx.goals || "（未设定）"}
${transcriptSection}
回答要求：
1. 直接回答问题，不要复述卡片内容开场；默认中文。
2. 结合记忆和屏幕上下文，答案要贴用户当前处境，不要泛泛科普。
3. 需要新信息时用 WebSearch / WebFetch 查证，给出真实可访问的 URL，不要编造。
4. 简洁优先：默认 5 句话以内；用户明确要求展开时才展开。
5. 直接输出回答正文（纯文本），不要 JSON、不要 markdown 标题。

用户的问题：
${question}`;
}

/** Prepended to a resumed turn when a newer chronicle summary has appeared
 *  since the conversation's last answer — keeps NOW-context fresh without
 *  re-sending the whole bundle. */
export function buildChatFreshnessBlock(summary: { file: string; content: string }): string {
  return `[上下文更新] 用户当前屏幕摘要（${summary.file}）：\n${summary.content}\n---`;
}
