import type { TrendJudgment } from '../trend/types.ts';
import { STRATEGY_ENGINE_HASH, type Condition, type StrategySpec } from './types.ts';

export type ComposeOptions = {
  id?: string;
  name?: string;
  quantity?: number;
  stopAtr?: number;
  riskReward?: number;
  timeLimitBars?: number;
  side?: 'long' | 'short' | 'both';
  aiHint?: string;
};

// 规则驱动：把「技术指标判断」的匹配项组装为声明式策略规格。
export function composeStrategySpec(judgment: TrendJudgment, opts: ComposeOptions = {}): StrategySpec {
  const dir = judgment.direction;
  const side: 'long' | 'short' | 'both' = opts.side
    ?? (dir === 'neutral' ? (judgment.htfContext?.direction === 'short' ? 'short' : 'long') : dir);
  const sign = side === 'short' ? -1 : 1;
  const matched = new Set(judgment.checks.filter(c => c.state === 'matched').map(c => c.id));

  const entry: Condition[] = [];
  const filters: Condition[] = [];

  // 方向基准：EMA 快慢排列 + 价格相对 VWAP 同侧
  entry.push({ left: { ref: 'emaFast' }, op: side === 'long' ? 'gt' : 'lt', right: { ref: 'emaSlow' } });
  entry.push({ left: { ref: 'close' }, op: side === 'long' ? 'gt' : 'lt', right: { ref: 'vwap' } });
  if (matched.has('rsi_zone')) {
    entry.push(side === 'long'
      ? { left: { ref: 'rsi' }, op: 'between', right: 50, right2: 72 }
      : { left: { ref: 'rsi' }, op: 'between', right: 28, right2: 50 });
  }
  if (matched.has('macd_hist')) {
    entry.push({ left: { ref: 'macdHist' }, op: side === 'long' ? 'gt' : 'lt', right: 0 });
  }
  if (matched.has('bb_position')) {
    entry.push({ left: { ref: 'percentB' }, op: side === 'long' ? 'gt' : 'lt', right: 0.5 });
  }
  if (matched.has('adx_strength')) {
    filters.push({ left: { ref: 'adx' }, op: 'gt', right: 20 });
  }

  const htfFilter = judgment.htfContext
    ? {
      intervalMs: judgment.htfContext.intervalMs,
      requireRegime: (side === 'long' ? 'trend_up' : 'trend_down') as 'trend_up' | 'trend_down',
      alignedOnly: matched.has('htf_align'),
    }
    : undefined;

  const matchedLabels = judgment.checks.filter(c => c.state === 'matched').map(c => c.id);
  const rationale = `由 T0=${new Date(judgment.anchor).toISOString()} 判断(${dir}, 评分 ${judgment.score})组装；匹配项: ${matchedLabels.join(', ') || '无'}` +
    (opts.aiHint ? `；AI 建议: ${opts.aiHint}` : '');

  return {
    id: opts.id ?? `spec-${judgment.anchor}-${side}`,
    name: opts.name ?? `趋势跟随(${side})`,
    version: 1,
    timeframe: 'M5',
    htfFilter,
    direction: side,
    entry: { mode: 'ALL', conditions: entry },
    filters,
    exit: {
      stop: { type: 'atr', value: opts.stopAtr ?? 2 },
      takeProfit: { type: 'rr', value: opts.riskReward ?? 2 },
      trailing: { type: 'atr', value: 2, activateAfterR: 1 },
      timeLimitBars: opts.timeLimitBars ?? 72,
    },
    sizing: { type: 'fixedQty', value: opts.quantity ?? 0.1 },
    costPoints: 10,
    rationale,
    engineHash: STRATEGY_ENGINE_HASH,
  };
}
