import type { IndicatorRow } from '../market/types.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '../indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '../indicators/cci.ts';
import {
  DEFAULT_TREND_CONFIG, TREND_ENGINE_HASH, TREND_RULE_VERSION,
  type HtfContext, type TrendCheck, type TrendConfig, type TrendJudgment,
} from './types.ts';

const finite = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

type CheckInput = {
  id: string; group: string; weight: number;
  ok: boolean | null; // null => missing
  evidence: string;
  values: Record<string, number | null>;
};

function toCheck(c: CheckInput): TrendCheck {
  return {
    id: c.id, group: c.group, weight: c.weight,
    state: c.ok == null ? 'missing' : c.ok ? 'matched' : 'failed',
    evidence: c.evidence, values: c.values,
  };
}

function candleHints(row: IndicatorRow, prev?: IndicatorRow): string[] {
  const span = row.high - row.low;
  const body = Math.abs(row.close - row.open);
  const upper = row.high - Math.max(row.open, row.close);
  const lower = Math.min(row.open, row.close) - row.low;
  const hints: string[] = [];
  if (span > 0 && lower / span >= 0.6) hints.push('长下影');
  if (span > 0 && upper / span >= 0.6) hints.push('长上影');
  if (prev && row.time - prev.time === 300000) {
    if (row.high <= prev.high && row.low >= prev.low) hints.push('内包');
    const bullEngulf = row.close > row.open && prev.close < prev.open && row.open <= prev.close && row.close >= prev.open;
    const bearEngulf = row.close < row.open && prev.close > prev.open && row.open >= prev.close && row.close <= prev.open;
    if (bullEngulf) hints.push('看涨吞没');
    if (bearEngulf) hints.push('看跌吞没');
  }
  if (span > 0 && body / span >= 0.6) hints.push(row.close >= row.open ? '强阳实体' : '强阴实体');
  return hints;
}

export function computeTrendJudgment(args: {
  rows: IndicatorRow[];
  index: number;
  htf?: HtfContext | null;
  config?: Partial<TrendConfig>;
}): TrendJudgment {
  const { rows, index } = args;
  const cfg: TrendConfig = { ...DEFAULT_TREND_CONFIG, ...(args.config ?? {}) };
  const htf = args.htf ?? null;
  const row = rows[index];
  if (!row) throw new Error('判断时点不存在');
  const prev = index > 0 ? rows[index - 1] : undefined;
  const trend = withTrendIndicators(rows, DEFAULT_EMA_STOCH);
  const cci = withCciIndicators(rows, DEFAULT_CCI_VWAP);
  const t = trend[index];
  const c = cci[index];
  const slopeBase = index - cfg.slopeBars >= 0 ? cci[index - cfg.slopeBars] : null;

  const percentB = finite(row.upper) && finite(row.lower) && row.upper !== row.lower
    ? (row.close - row.lower) / (row.upper - row.lower) : null;
  const vwapSlope = finite(c?.vwap) && finite(slopeBase?.vwap) ? (c!.vwap! - slopeBase!.vwap!) : null;
  const volWindow = rows.slice(Math.max(0, index - cfg.volMaPeriod + 1), index + 1);
  const volMa = volWindow.length ? volWindow.reduce((s, r) => s + r.volume, 0) / volWindow.length : null;

  const biasLong = finite(t?.emaFast) && finite(t?.emaSlow) && finite(c?.vwap)
    ? (t!.emaFast! > t!.emaSlow! && row.close > c!.vwap! && (vwapSlope ?? 0) > 0) : false;
  const biasShort = finite(t?.emaFast) && finite(t?.emaSlow) && finite(c?.vwap)
    ? (t!.emaFast! < t!.emaSlow! && row.close < c!.vwap! && (vwapSlope ?? 0) < 0) : false;
  const direction: TrendJudgment['direction'] = biasLong ? 'long' : biasShort ? 'short' : 'neutral';
  const sign = direction === 'long' ? 1 : direction === 'short' ? -1 : 0;

  const rsi = row.rsi;
  const prevRsi = prev?.rsi ?? null;
  const rsiDirOk = finite(rsi) && finite(prevRsi)
    ? (direction === 'long' ? rsi! >= 50 && rsi! <= 72 && rsi! > prevRsi!
      : direction === 'short' ? rsi! >= 28 && rsi! <= 50 && rsi! < prevRsi! : false) : null;

  const hist = row.macdHist;
  const prevHist = prev?.macdHist ?? null;
  const histOk = finite(hist) && finite(prevHist)
    ? (direction === 'long' ? hist! > 0 && hist! >= prevHist!
      : direction === 'short' ? hist! < 0 && hist! <= prevHist! : false) : null;

  const emaAlign = finite(t?.emaFast) && finite(t?.emaSlow)
    ? (direction === 'long' ? t!.emaFast! > t!.emaSlow! : direction === 'short' ? t!.emaFast! < t!.emaSlow! : false) : null;
  const adxOk = finite(t?.adx) ? t!.adx! >= cfg.adxMin : null;
  const bbOk = finite(percentB)
    ? (direction === 'long' ? percentB! >= 0.5 : direction === 'short' ? percentB! <= 0.5 : false) : null;
  const volOk = finite(volMa) && finite(row.volume) ? row.volume >= volMa! : null;

  const hints = candleHints(row, prev);
  const patternOk = hints.length > 0
    ? (direction === 'long' ? !hints.includes('长上影') : direction === 'short' ? !hints.includes('长下影') : null)
    : null;

  const htfAligned = htf == null ? null
    : direction === 'neutral' ? false
      : (direction === 'long' && htf.direction === 'long') || (direction === 'short' && htf.direction === 'short');

  const checks: TrendCheck[] = [
    toCheck({ id: 'ema_align', group: '趋势方向', weight: 2, ok: emaAlign,
      evidence: 'EMA 快慢线排列与方向一致', values: { emaFast: t?.emaFast ?? null, emaSlow: t?.emaSlow ?? null } }),
    toCheck({ id: 'vwap_slope', group: '趋势方向', weight: 1, ok: finite(vwapSlope) ? sign * vwapSlope! > 0 : null,
      evidence: 'VWAP 斜率与方向一致', values: { vwapSlope, vwap: c?.vwap ?? null } }),
    toCheck({ id: 'adx_strength', group: '趋势方向', weight: 2, ok: adxOk,
      evidence: `ADX ≥ ${cfg.adxMin} 视为有效趋势`, values: { adx: t?.adx ?? null } }),
    toCheck({ id: 'rsi_zone', group: '动量', weight: 1.5, ok: rsiDirOk,
      evidence: 'RSI 处于顺势区间且方向一致', values: { rsi, prevRsi } }),
    toCheck({ id: 'macd_hist', group: '动量', weight: 1.5, ok: histOk,
      evidence: 'MACD 柱同向且未转弱', values: { macdHist: hist, prevHist } }),
    toCheck({ id: 'bb_position', group: '位置/波动', weight: 1, ok: bbOk,
      evidence: '价格位于布林中轨同侧', values: { percentB } }),
    toCheck({ id: 'vol_ma', group: '量能', weight: 1, ok: volOk,
      evidence: '成交量不低于均量', values: { volume: row.volume, volMa } }),
    toCheck({ id: 'candle_pattern', group: '形态', weight: 1, ok: patternOk,
      evidence: 'K 线形态无反向警示', values: { body: Math.abs(row.close - row.open) } }),
    toCheck({ id: 'htf_align', group: '多周期', weight: 1.5, ok: htfAligned,
      evidence: 'H1 大级别方向与 M5 一致', values: { htfAdx: htf?.adx ?? null, htfRsi: htf?.rsi ?? null } }),
  ];

  const totalWeight = checks.reduce((s, ck) => s + ck.weight, 0);
  const matchedWeight = checks.filter(ck => ck.state === 'matched').reduce((s, ck) => s + ck.weight, 0);
  const score = totalWeight ? Math.round(matchedWeight / totalWeight * 100) : 0;

  const regime: TrendJudgment['regime'] = !finite(t?.adx) ? 'unknown'
    : t!.adx! < cfg.adxMin ? 'range'
      : direction === 'long' ? 'trend_up' : direction === 'short' ? 'trend_down' : 'range';

  const swingSlice = rows.slice(Math.max(0, index - cfg.swingBars + 1), index + 1);
  const swingHigh = swingSlice.length ? Math.max(...swingSlice.map(r => r.high)) : null;
  const swingLow = swingSlice.length ? Math.min(...swingSlice.map(r => r.low)) : null;
  const keyLevels: { label: string; price: number }[] = [];
  const push = (label: string, price: number | null | undefined) => { if (finite(price)) keyLevels.push({ label, price: price as number }); };
  push('VWAP', c?.vwap); push('EMA快', t?.emaFast); push('EMA慢', t?.emaSlow);
  push('布林中轨', row.mid); push('布林上轨', row.upper); push('布林下轨', row.lower);
  push('近端高点', swingHigh); push('近端低点', swingLow);

  const patternHints = [...hints];
  if (htf) patternHints.push(`H1:${htf.regime}${htfAligned ? '(同向)' : '(不一致)'}`);

  return {
    anchor: row.time, index, direction, score, checks, keyLevels, regime,
    htfContext: htf, patternHints, ruleVersion: TREND_RULE_VERSION, engineHash: TREND_ENGINE_HASH,
  };
}
