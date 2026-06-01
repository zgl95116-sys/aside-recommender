import type { Scene } from "@shared/types";
import type { RunAgentOpts, RunAgentResult } from "./recommender";
import { META_DEFAULT_MAX_FIRE, META_TIMEOUT_MS } from "./config";
import { buildMetaPrompt } from "./prompts";

export { buildMetaPrompt };

export type MetaSelectorOpts = {
  candidates: Scene[];
  longTermProfile: string;
  preferenceProfile?: string;
  recentSummariesTail: string;   // accumulated summaries since last card, capped
  triggerSummary: string;
  goals: string;
  recentCards: { sceneName: string; title: string; at: string; sourceType?: string; tags?: string[] }[];
  /** ISO timestamp of the most recent card actually delivered to the UI. */
  lastCardAt?: string | null;
  runAgent: (opts: RunAgentOpts) => Promise<RunAgentResult>;
  logger?: (line: string) => void;
  maxFire?: number;              // default 2
};

export type MetaSelection = {
  reasoning: string;
  fire: string[];               // scene ids
  rawResponse?: string;
  authError?: boolean;          // set true if Codex returned 401/403
};

function fallbackCurrentTaskScene(opts: MetaSelectorOpts): Scene | null {
  const currentTask = opts.candidates.find(s =>
    s.id === "scene-current-task"
    || /当前任务|工作流|发布检查|task/i.test(`${s.name}\n${s.prompt}`)
  );
  if (!currentTask) return null;

  const trigger = opts.triggerSummary.toLowerCase();
  const context = `${opts.recentSummariesTail}\n${opts.triggerSummary}`.toLowerCase();
  if (/屏幕分享|正在演示|zoom.+会议|视频会议|正在开会/.test(trigger)) return null;
  if (!/(aside|localhost|local project|本地项目|代码|调试|运行|ui|动效|交互|发布|提交|任务|表单|审核|邀请|文档|issue|pull request|pr\b|release)/i.test(context)) {
    return null;
  }
  return currentTask;
}

function hasEvalSignal(text: string): boolean {
  return /评测|测试集|打标|判分|回归|eval|benchmark|bench|judge|rubric|harness/i.test(text);
}

function isFrontierScene(scene: Scene): boolean {
  const text = `${scene.id}\n${scene.name}\n${scene.prompt}`;
  return /(新闻|产品|竞品|开源|github|前沿|frontier|release|changelog|model update|模型发布)/i.test(text)
    && !/(只推前沿学术论文|论文灵感)/i.test(text);
}

function isEvalHeavyScene(scene: Scene): boolean {
  const text = `${scene.id}\n${scene.name}\n${scene.prompt}`;
  return hasEvalSignal(text) && !isFrontierScene(scene);
}

function hasEvalPressure(opts: MetaSelectorOpts): boolean {
  const recentEvalCards = opts.recentCards.filter(c =>
    hasEvalSignal(`${c.sceneName}\n${c.title}\n${c.sourceType ?? ""}\n${c.tags?.join(" ") ?? ""}`)
  ).length;
  const recentEvalRatio = opts.recentCards.length > 0 ? recentEvalCards / opts.recentCards.length : 0;
  const summaryEval = hasEvalSignal(`${opts.recentSummariesTail}\n${opts.triggerSummary}`);
  return recentEvalCards >= 3 || (opts.recentCards.length >= 5 && recentEvalRatio >= 0.4) || (recentEvalCards >= 1 && summaryEval);
}

function applyFrontierBalance(filtered: string[], opts: MetaSelectorOpts, max: number, log: (line: string) => void): string[] {
  if (filtered.length === 0) return filtered;
  if (!hasEvalPressure(opts)) return filtered;
  const candidateById = new Map(opts.candidates.map(s => [s.id, s]));
  const frontier = opts.candidates.find(s => isFrontierScene(s) && !filtered.includes(s.id));
  if (!frontier) return filtered;

  const evalIndex = filtered.findIndex(id => {
    const scene = candidateById.get(id);
    return scene ? isEvalHeavyScene(scene) : false;
  });
  if (evalIndex >= 0) {
    const next = [...filtered];
    next[evalIndex] = frontier.id;
    const balanced = Array.from(new Set(next)).slice(0, max);
    log(`meta balance: eval-heavy recent context, replacing ${filtered[evalIndex]} with ${frontier.id}`);
    return balanced;
  }

  if (filtered.some(id => {
    const scene = candidateById.get(id);
    return scene ? isFrontierScene(scene) : false;
  })) return filtered;

  const currentTask = filtered.find(id => {
    const scene = candidateById.get(id);
    return scene && fallbackCurrentTaskScene({ ...opts, candidates: [scene] });
  });
  const next = currentTask
    ? [currentTask, frontier.id, ...filtered.filter(id => id !== currentTask)]
    : [frontier.id, ...filtered];
  const balanced = Array.from(new Set(next)).slice(0, max);
  log(`meta balance: eval-heavy recent context, prioritizing ${frontier.id}`);
  return balanced;
}

function reasoningRequestsQuiet(reasoning: string): boolean {
  return /保持沉默|先不打扰|不打扰|不打断|暂不推送|先不推送|先不推|不推卡|先不推卡|不发卡|不必发卡|无需推送|避免打扰|重复价值偏低|价值偏低|没有足够.{0,12}(?:信号|理由).{0,12}(?:插卡|推卡|推送)?|无足够.{0,12}(?:信号|理由)|不值得(?:插卡|推卡|推送)|没有必要(?:插卡|推卡|推送)|不必(?:插卡|推卡|推送)|(?:不适合|不宜|不应|不要).{0,16}(?:侧边卡|插入|插卡|推卡|推送).{0,16}打断|先不(?:堆|叠加)|不再(?:堆|叠加)/.test(reasoning);
}

export function parseMetaResponse(rawOuter: string): MetaSelection {
  // The CLI wraps in { result: "..." }. Unwrap, strip fences.
  let inner = rawOuter.trim();
  try {
    const env = JSON.parse(inner);
    if (env && typeof env === "object" && typeof env.result === "string") inner = env.result;
  } catch { /* not envelope */ }
  const fenced = inner.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) inner = fenced[1];
  inner = inner.trim();
  const o = JSON.parse(inner);
  if (!o || typeof o !== "object") throw new Error("meta-not-object");
  if (typeof o.reasoning !== "string") throw new Error("meta-reasoning-missing");
  if (!Array.isArray(o.fire)) throw new Error("meta-fire-not-array");
  if (!o.fire.every((x: unknown) => typeof x === "string")) throw new Error("meta-fire-non-string");
  return { reasoning: o.reasoning, fire: o.fire as string[] };
}

export async function selectScenes(opts: MetaSelectorOpts): Promise<MetaSelection> {
  const log = opts.logger ?? (() => {});
  const max = opts.maxFire ?? META_DEFAULT_MAX_FIRE;

  // Trivial cases — skip the meta call to save money.
  if (opts.candidates.length === 0) {
    log("meta: 0 candidates, skipping meta call");
    return { reasoning: "no-candidates", fire: [] };
  }
  if (opts.candidates.length === 1) {
    log(`meta: 1 candidate (${opts.candidates[0].id}), skipping meta call`);
    return { reasoning: "single-candidate", fire: [opts.candidates[0].id] };
  }

  const prompt = buildMetaPrompt(opts);
  log(`meta call: ${opts.candidates.length} candidates, prompt ${prompt.length} chars`);
  // Meta call uses skipValidation since the response shape differs from the
  // card schema.
  const res = await opts.runAgent({
    prompt,
    logger: log,
    timeoutMs: META_TIMEOUT_MS,
    skipValidation: true,
  });
  if (res.kind === "auth-error") {
    log(`meta auth-error (${res.httpStatus}); aborting round, do NOT fire fail-safe`);
    return { reasoning: `auth-error:${res.httpStatus}`, fire: [], authError: true };
  }
  if (res.kind !== "ok") {
    log(`meta failed (${res.kind}); skipping round`);
    return { reasoning: `meta-failed:${res.kind}`, fire: [] };
  }
  let sel: MetaSelection;
  try {
    sel = parseMetaResponse(res.rawStdout);
  } catch (e) {
    log(`meta parse failed: ${String(e).slice(0, 200)}`);
    return { reasoning: `meta-parse-failed`, fire: [] };
  }
  // Filter fire list to known candidate ids; cap at max.
  const candidateIds = new Set(opts.candidates.map(s => s.id));
  let filtered = sel.fire.filter(id => candidateIds.has(id)).slice(0, max);
  if (filtered.length === 0) {
    const fallback = reasoningRequestsQuiet(sel.reasoning) ? null : fallbackCurrentTaskScene(opts);
    if (fallback) {
      filtered = [fallback.id];
      log(`meta fallback: empty fire but active task context matched ${fallback.id}`);
    } else if (reasoningRequestsQuiet(sel.reasoning)) {
      log("meta fallback suppressed: reasoning requested quiet");
    }
  }
  filtered = applyFrontierBalance(filtered, opts, max, log);
  log(`meta selected: [${filtered.join(", ")}] — ${sel.reasoning.slice(0, 200)}`);
  return { reasoning: sel.reasoning, fire: filtered };
}
