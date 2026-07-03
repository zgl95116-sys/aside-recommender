export function buildClaudeArgs(o: {
  mode: "exec" | "resume";
  sessionId: string | null;
  model: string;
  tools: string;
}): string[];
export function adaptPrompt(prompt: string, images: string[]): string;
export function extractClaudeResult(json: {
  type?: string;
  is_error?: boolean;
  subtype?: string;
  result?: string;
  session_id?: string;
}): { text: string; sessionId: string | null };
