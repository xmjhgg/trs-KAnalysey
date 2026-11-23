import type { Candle } from '../market/types.ts';
import { H1 } from '../market/types.ts';
import { withIndicators } from '../indicators/base.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '../indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '../indicators/cci.ts';
import type { HtfContext } from './types.ts';

// 大级别（H1）背景：取 T0 之前最后一根已收盘 H1 的趋势/ADX/VWAP/RSI。
export function computeHtfContext(h1Rows: Candle[], anchor: number, intervalMs = H1): HtfContext | null {
  if (!h1Rows || !h1Rows.length) return null;
  const base = withIndicators(h1Rows, 14, 20, 2, 14);
  const trend = withTrendIndicators(h1Rows, DEFAULT_EMA_STOCH, intervalMs);
  const cci = withCciIndicators(h1Rows, DEFAULT_CCI_VWAP, intervalMs);
  let idx = -1;
  for (let i = 0; i < h1Rows.length; i++) {
    if (h1Rows[i].time + intervalMs <= anchor) idx = i; else break;
  }
  if (idx < 0) return null;
  const r = base[idx], t = trend[idx], c = cci[idx];
  const direction: 'long' | 'short' | 'neutral' =
    t.emaFast != null && t.emaSlow != null && c.vwap != null
      ? (t.emaFast > t.emaSlow && r.close > c.vwap ? 'long'
        : t.emaFast < t.emaSlow && r.close < c.vwap ? 'short' : 'neutral')
      : 'neutral';
  const regime: HtfContext['regime'] = t.adx != null && t.adx >= 20
    ? (direction === 'long' ? 'trend_up' : direction === 'short' ? 'trend_down' : 'range')
    : 'range';
  return { intervalMs, regime, direction, adx: t.adx, rsi: r.rsi, vwap: c.vwap, aligned: null };
}
