export type Sample = {
  at: string;
  app: string | null;
  title: string | null;
  url: string | null;
  frame: string | null;
};
export function summaryDir(): string;
export function buildSummaryFileName(now?: Date): string;
export function buildSummarizeArgs(imageFiles: string[], outputFile: string): string[];
export function buildTimeline(samples: Sample[]): string[];
export function shouldCaptureFrame(prev: Sample | null, cur: Sample, sampleIndex: number): boolean;
export function pickFrames(samples: Sample[], cap: number): string[];
export function redactSample(s: Sample, blocklist: string[]): Sample;
export function buildSummarizePrompt(o: {
  timeline: string[];
  prevSummaryTail: string;
  frameCount: number;
}): string;
export function effectiveBlocklist(envValue: string | undefined): string[];
export function isLikelySameScene(prevBytes: number | null, curBytes: number | null): boolean;
