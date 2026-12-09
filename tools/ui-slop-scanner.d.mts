export type UiSlopMetric = 'sub12Arbitrary' | 'text2xs' | 'noteUsage';

export interface UiSlopScanResult {
  sub12Arbitrary: number;
  text2xs: number;
  noteUsage: number;
  lines: Record<UiSlopMetric, number[]>;
}

export type UiSlopBaseline = Record<string, Record<UiSlopMetric, number>>;

export interface UiSlopViolation {
  file: string;
  line: number;
  rule: string;
  snippet: string;
  fix: string;
}

export declare const DEFAULT_BASELINE_PATH: string;
export declare const UI_SLOP_METRICS: readonly UiSlopMetric[];
export declare function stripCommentsPreserveLines(src: string): string;
export declare function isPresentationTsxPath(relPath: string): boolean;
export declare function scanUiSlop(raw: string): UiSlopScanResult;
export declare function loadUiSlopBaseline(baselinePath?: string): UiSlopBaseline;
export declare function collectPresentationTsxFiles(rootDir?: string): string[];
export declare function buildUiSlopBaseline(rootDir?: string): UiSlopBaseline;
export declare function checkUiSlopExceedances(
  relPath: string,
  raw: string,
  baseline: UiSlopBaseline,
): UiSlopViolation[];
