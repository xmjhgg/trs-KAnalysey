export type IndicatorRef =
  | 'open' | 'high' | 'low' | 'close' | 'volume'
  | 'rsi' | 'ema' | 'emaFast' | 'emaSlow' | 'vwap'
  | 'adx' | 'plusDI' | 'minusDI' | 'cci'
  | 'bb.upper' | 'bb.mid' | 'bb.lower' | 'percentB'
  | 'macd' | 'macdSignal' | 'macdHist' | 'atr'
  | 'stoch.k' | 'stoch.d';

export type IndicatorExpr = { ref: IndicatorRef; offset?: number };
export type ConditionOp = 'gt' | 'lt' | 'crossAbove' | 'crossBelow' | 'rising' | 'falling' | 'between';

export type Condition = {
  left: IndicatorExpr;
  op: ConditionOp;
  right: number | IndicatorExpr;
  right2?: number;
};

export type StopType = 'atr' | 'pct' | 'fixed' | 'structure';
export type TakeProfitType = 'rr' | 'atr' | 'pct' | 'indicator';

export type StrategySpec = {
  id: string;
  name: string;
  version: number;
  timeframe: 'M5';
  htfFilter?: { intervalMs: number; requireRegime: 'trend_up' | 'trend_down' | 'any'; alignedOnly: boolean };
  direction: 'long' | 'short' | 'both';
  entry: { mode: 'ALL' | 'ANY'; conditions: Condition[] };
  filters: Condition[];
  exit: {
    stop: { type: StopType; value: number };
    takeProfit: { type: TakeProfitType; value: number };
    trailing?: { type: 'atr'; value: number; activateAfterR: number };
    timeLimitBars?: number;
  };
  sizing: { type: 'fixedQty' | 'riskPct'; value: number };
  costPoints: number;
  rationale: string;
  engineHash: string;
};

export const STRATEGY_ENGINE_HASH = 'strategy-engine-v1';
