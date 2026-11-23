import type { Condition, IndicatorExpr, StrategySpec } from './types.ts';

const INDICATOR_REFS = new Set([
  'open', 'high', 'low', 'close', 'volume', 'rsi', 'ema', 'emaFast', 'emaSlow', 'vwap',
  'adx', 'plusDI', 'minusDI', 'cci', 'bb.upper', 'bb.mid', 'bb.lower', 'percentB',
  'macd', 'macdSignal', 'macdHist', 'atr', 'stoch.k', 'stoch.d',
]);
const OPS = new Set(['gt', 'lt', 'crossAbove', 'crossBelow', 'rising', 'falling', 'between']);

function checkExpr(e: IndicatorExpr, where: string, errors: string[]) {
  if (!e || typeof e.ref !== 'string' || !INDICATOR_REFS.has(e.ref)) errors.push(`${where}: 指标引用无效`);
  if (e?.offset != null && (!Number.isInteger(e.offset) || e.offset < 0 || e.offset > 120)) errors.push(`${where}: offset 无效`);
}

function checkCondition(c: Condition, where: string, errors: string[]) {
  if (!c || !OPS.has(c.op)) { errors.push(`${where}: 条件操作符无效`); return; }
  checkExpr(c.left, `${where}.left`, errors);
  if (typeof c.right === 'number') { if (!Number.isFinite(c.right)) errors.push(`${where}.right: 阈值无效`); }
  else checkExpr(c.right, `${where}.right`, errors);
  if (c.op === 'between' && (typeof c.right !== 'number' || typeof c.right2 !== 'number' || c.right2 < c.right)) {
    errors.push(`${where}: between 需要 right<=right2 的数值区间`);
  }
}

export function validateStrategySpec(spec: StrategySpec): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!spec || typeof spec !== 'object') return { valid: false, errors: ['策略规格为空'] };
  if (spec.timeframe !== 'M5') errors.push('timeframe 必须为 M5');
  if (!['long', 'short', 'both'].includes(spec.direction)) errors.push('direction 无效');
  if (!spec.entry || !['ALL', 'ANY'].includes(spec.entry.mode)) errors.push('entry.mode 无效');
  if (!Array.isArray(spec.entry?.conditions) || spec.entry.conditions.length === 0) errors.push('entry.conditions 不能为空');
  else spec.entry.conditions.forEach((c, i) => checkCondition(c, `entry[${i}]`, errors));
  if (!Array.isArray(spec.filters)) errors.push('filters 必须为数组');
  else spec.filters.forEach((c, i) => checkCondition(c, `filter[${i}]`, errors));
  if (!spec.exit || !spec.exit.stop || !spec.exit.takeProfit) errors.push('exit 不完整');
  else {
    if (!['atr', 'pct', 'fixed', 'structure'].includes(spec.exit.stop.type)) errors.push('exit.stop.type 无效');
    if (!(spec.exit.stop.value > 0)) errors.push('exit.stop.value 必须为正');
    if (!['rr', 'atr', 'pct', 'indicator'].includes(spec.exit.takeProfit.type)) errors.push('exit.takeProfit.type 无效');
    if (!(spec.exit.takeProfit.value > 0)) errors.push('exit.takeProfit.value 必须为正');
    if (spec.exit.timeLimitBars != null && (!Number.isInteger(spec.exit.timeLimitBars) || spec.exit.timeLimitBars < 1)) errors.push('timeLimitBars 无效');
  }
  if (!spec.sizing || !['fixedQty', 'riskPct'].includes(spec.sizing.type) || !(spec.sizing.value > 0)) errors.push('sizing 无效');
  if (!(spec.costPoints >= 0)) errors.push('costPoints 无效');
  if (spec.htfFilter && !['trend_up', 'trend_down', 'any'].includes(spec.htfFilter.requireRegime)) errors.push('htfFilter.requireRegime 无效');
  return { valid: errors.length === 0, errors };
}
