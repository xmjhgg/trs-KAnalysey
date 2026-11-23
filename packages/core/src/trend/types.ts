export type TrendCheckState = 'matched' | 'failed' | 'missing';

export type TrendCheck = {
  id: string;
  group: string;
  state: TrendCheckState;
  weight: number;
  evidence: string;
  values: Record<string, number | null>;
};

export type HtfContext = {
  intervalMs: number;
  regime: 'trend_up' | 'trend_down' | 'range' | 'unknown';
  direction: 'long' | 'short' | 'neutral';
  adx: number | null;
  rsi: number | null;
  vwap: number | null;
  aligned: boolean | null;
};

export type TrendJudgment = {
  anchor: number;
  index: number;
  direction: 'long' | 'short' | 'neutral';
  score: number;
  checks: TrendCheck[];
  keyLevels: { label: string; price: number }[];
  regime: 'trend_up' | 'trend_down' | 'range' | 'unknown';
  htfContext: HtfContext | null;
  patternHints: string[];
  ruleVersion: string;
  engineHash: string;
};

export type TrendConfig = {
  adxMin: number;
  slopeBars: number;
  volMaPeriod: number;
  swingBars: number;
};

export const DEFAULT_TREND_CONFIG: TrendConfig = {
  adxMin: 20,
  slopeBars: 3,
  volMaPeriod: 20,
  swingBars: 20,
};

export const TREND_RULE_VERSION = 'trend-rules-v1';
export const TREND_ENGINE_HASH = 'trend-engine-v1';
