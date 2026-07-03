export type ParsedArgv = {
  mode: "exec" | "resume";
  sessionId: string | null;
  outputFile: string | null;
  images: string[];
  emitThread: boolean;
};
export type BuiltRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
};
export type RequestInputs = {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokens: number;
  prompt: string;
  images: string[];
  history: { role: string; content: unknown }[];
};
export function parseAgentArgv(args: string[]): ParsedArgv;
export function buildAnthropicRequest(o: RequestInputs): BuiltRequest;
export function buildOpenAIRequest(o: RequestInputs): BuiltRequest;
export function extractAnthropicText(json: unknown): string;
export function extractOpenAIText(json: unknown): string;
