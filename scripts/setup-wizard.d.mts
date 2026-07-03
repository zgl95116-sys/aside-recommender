export type WizardAnswers = {
  source: "builtin" | "chronicle" | "custom";
  customDir?: string;
  backend: "codex" | "claude" | "api-anthropic" | "api-openai" | "mock";
  apiKey?: string;
  apiBase?: string;
  apiModel?: string;
  lang: string;
  goal: string;
};
export type WizardPlan = {
  env: Record<string, string>;
  goal: string | null;
  notes: string[];
};
export function mergeEnv(existingText: string, updates: Record<string, string>): string;
export function planFromAnswers(a: WizardAnswers): WizardPlan;
