import type { Candle, IndicatorRow } from '../market/types.ts';
import { M5 } from '../market/types.ts';
import { withIndicators } from '../indicators/base.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '../indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '../indicators/cci.ts';
import type { Signal, Direction } from '../trading/types.ts';
import type { Condition, IndicatorExpr, IndicatorRef, StrategySpec } from '../strategy-spec/types.ts';

type Series = {
  baseVal: (ref: IndicatorRef, i: number) => number | null;
};

function buildSeries(rows: IndicatorRow[]): Series {
  const trend = withTrendIndicators(rows, DEFAULT_EMA_STOCH);
  const cci = withCciIndicators(rows, DEFAULT_CCI_VWAP);
  const baseVal = (ref: IndicatorRef, i: number): number | null => {
    const r = rows[i];
    if (!r) return null;
    switch (ref) {
      case 'open': return r.open;
      case 'high': return r.high;
      case 'low': return r.low;
      case 'close': return r.close;
      case 'volume': return r.volume;
      case 'rsi': return r.rsi;
      case 'ema': case 'emaFast': return trend[i].emaFast;
      case 'emaSlow': return trend[i].emaSlow;
      case 'vwap': return cci[i].vwap;
      case 'adx': return trend[i].adx ?? cci[i].adx;
      case 'plusDI': return trend[i].plusDI;
      case 'minusDI': return trend[i].minusDI;
      case 'cci': return cci[i].cci;
      case 'bb.upper': return r.upper;
      case 'bb.mid': return r.mid;
      case 'bb.lower': return r.lower;
      case 'percentB': return r.upper != null && r.lower != null && r.upper !== r.lower ? (r.close - r.lower) / (r.upper - r.lower) : null;
      case 'macd': return r.macd;
      case 'macdSignal': return r.macdSignal;
      case 'macdHist': return r.macdHist;
      case 'atr': return r.atr ?? trend[i].atr;
      case 'stoch.k': return trend[i].k;
      case 'stoch.d': return trend[i].d;
      default: return null;
    }
  };
  return { baseVal };
}

function evalExpr(series: Series, e: IndicatorExpr, i: number): number | null {
  return series.baseVal(e.ref, i - (e.offset ?? 0));
}

function evalCondition(series: Series, c: Condition, i: number): boolean {
  const left = evalExpr(series, c.left, i);
  if (left == null) return false;
  const rightNum = (j: number): number | null => typeof c.right === 'number' ? c.right : evalExpr(series, c.right, j);
  const right = rightNum(i);
  if (right == null) return false;
  switch (c.op) {
    case 'gt': return left > right;
    case 'lt': return left < right;
    case 'between': return typeof c.right2 === 'number' && left >= right && left <= c.right2;
    case 'rising': {
      const prev = evalExpr(series, c.left, i - 1);
      return prev != null && left > prev;
    }
    case 'falling': {
      const prev = evalExpr(series, c.left, i - 1);
      return prev != null && left < prev;
    }
    case 'crossAbove': {
      const lprev = evalExpr(series, c.left, i - 1), rprev = rightNum(i - 1);
      return lprev != null && rprev != null && left > right && lprev <= rprev;
    }
    case 'crossBelow': {
      const lprev = evalExpr(series, c.left, i - 1), rprev = rightNum(i - 1);
      return lprev != null && rprev != null && left < right && lprev >= rprev;
    }
    default: return false;
  }
}

function buildHtfRegime(rows: IndicatorRow[], h1Rows: Candle[], intervalMs: number): string[] {
  if (!h1Rows?.length) return [];
  const h1Base = withIndicators(h1Rows, 14, 20, 2, 14);
  const h1Trend = withTrendIndicators(h1Rows, DEFAULT_EMA_STOCH, intervalMs);
  const h1Cci = withCciIndicators(h1Rows, DEFAULT_CCI_VWAP, intervalMs);
  const regimeAt: string[] = [];
  let k = -1;
  for (let i = 0; i < rows.length; i++) {
    while (k + 1 < h1Rows.length && h1Rows[k + 1].time + intervalMs <= rows[i].time) k++;
    if (k < 0) { regimeAt.push('unknown'); continue; }
    const t = h1Trend[k], b = h1Base[k], c = h1Cci[k];
    let dir = 'range';
    if (t.emaFast != null && t.emaSlow != null && c.vwap != null) {
      if (t.emaFast > t.emaSlow && b.close > c.vwap) dir = 'trend_up';
      else if (t.emaFast < t.emaSlow && b.close < c.vwap) dir = 'trend_down';
    }
    regimeAt.push(t.adx != null && t.adx >= 20 ? dir : 'range');
  }
  return regimeAt;
}

export function simulateStrategy(rows: IndicatorRow[], spec: StrategySpec, h1Rows?: Candle[]): Signal[] {
  const series = buildSeries(rows);
  const htfRegime = spec.htfFilter ? buildHtfRegime(rows, h1Rows ?? [], spec.htfFilter.intervalMs) : null;
  const signals: Signal[] = [];
  const { exit } = spec;

  const stopFor = (side: Direction, entry: number, atr: number, idx: number): number => {
    const sign = side === 'long' ? 1 : -1;
    const { type, value } = exit.stop;
    if (type === 'atr') return entry - sign * value * (atr || 0);
    if (type === 'pct') return entry * (1 - sign * value / 100);
    if (type === 'fixed') return entry - sign * value;
    if (type === 'structure') {
      const n = Math.max(1, Math.round(value));
      const sl = rows.slice(Math.max(0, idx - n + 1), idx + 1);
      return side === 'long' ? Math.min(...sl.map(r => r.low)) : Math.max(...sl.map(r => r.high));
    }
    return entry - sign * (atr || 0);
  };
  const targetFor = (side: Direction, entry: number, stop: number, atr: number): number | null => {
    const sign = side === 'long' ? 1 : -1;
    const risk = Math.abs(entry - stop);
    const { type, value } = exit.takeProfit;
    if (type === 'rr') return entry + sign * value * risk;
    if (type === 'atr') return entry + sign * value * (atr || 0);
    if (type === 'pct') return entry * (1 + sign * value / 100);
    return null;
  };

  let active: Signal | null = null;
  let pending: { index: number; side: Direction } | null = null;
  let stop = 0, entryRef = 0, protectedPos = false, risk = 0;

  const closeActive = (i: number, price: number, reason: Signal['exitReason'], forced?: Signal['outcome']) => {
    if (!active) return;
    active.exitIndex = i; active.exit = price; active.bars = i - active.entryIndex + 1;
    active.exitTime = rows[i].time + M5; active.exitReason = reason;
    active.pnlPoints = (price - active.entry) * (active.direction === 'long' ? 1 : -1);
    active.outcome = forced ?? (reason === 'data_gap' ? 'flat' : active.pnlPoints > 0 ? 'win' : active.pnlPoints < 0 ? 'loss' : 'flat');
    active = null;
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (i > 0 && r.time - rows[i - 1].time !== M5) {
      if (active) closeActive(i - 1, rows[i - 1].close, 'data_gap', 'flat');
      pending = null;
    }

    if (pending) {
      const side = pending.side;
      const atr = rows[pending.index].atr ?? 0;
      const entry = r.open;
      const s = stopFor(side, entry, atr, pending.index);
      const tg = targetFor(side, entry, s, atr);
      stop = s; entryRef = entry; risk = Math.abs(entry - s); protectedPos = false;
      active = {
        id: `custom:${pending.index}:${side}`, strategyId: 'custom', strategyName: spec.name, strategyColor: '#58dec2',
        index: pending.index, entryIndex: i, exitIndex: i, direction: side, entry, target: tg, stop, exit: entry,
        rsi: rows[pending.index].rsi, outcome: 'open', bars: 1, time: r.time, exitTime: r.time + M5, events: [], exitReason: 'mark', pnlPoints: 0,
      };
      signals.push(active);
      pending = null;
    }

    if (active) {
      const side = active.direction;
      const atr = r.atr ?? 0;
      const stopHit = side === 'long' ? r.low <= stop : r.high >= stop;
      const tpHit = active.target != null && (side === 'long' ? r.high >= active.target : r.low <= active.target);
      if (stopHit && tpHit) {
        closeActive(i, stop, 'intrabar_conflict', 'flat');
      } else if (stopHit) {
        const price = side === 'long' ? Math.min(stop, r.open) : Math.max(stop, r.open);
        closeActive(i, price, protectedPos ? 'trailing_stop' : 'initial_stop');
      } else if (tpHit) {
        closeActive(i, active.target as number, 'take_profit');
      } else if (exit.timeLimitBars && i - active.entryIndex + 1 >= exit.timeLimitBars) {
        closeActive(i, r.close, 'time_limit');
      } else {
        active.exit = r.close; active.exitIndex = i; active.bars = i - active.entryIndex + 1; active.exitTime = r.time + M5;
        active.pnlPoints = (r.close - active.entry) * (side === 'long' ? 1 : -1);
        if (exit.trailing) {
          const { value, activateAfterR } = exit.trailing;
          const activated = side === 'long' ? r.close >= entryRef + activateAfterR * risk : r.close <= entryRef - activateAfterR * risk;
          if (activated && !protectedPos) {
            protectedPos = true;
            active.events!.push({ kind: 'protection', index: i, time: r.time + M5, price: r.close, fraction: 0, stopAfter: stop, label: '达到保护阈值 · 启动移动止损' });
          }
          if (protectedPos) {
            const candidate = side === 'long' ? r.close - value * atr : r.close + value * atr;
            stop = side === 'long' ? Math.max(stop, candidate) : Math.min(stop, candidate);
            active.stop = stop;
          }
        }
      }
    }

    // 收盘确认，下一根开盘进场
    if (!active && !pending && i + 1 < rows.length && rows[i + 1].time - r.time === M5) {
      let htfOk = true;
      if (spec.htfFilter && htfRegime) {
        const reg = htfRegime[i];
        const need = spec.htfFilter.requireRegime;
        if (need === 'any') htfOk = reg !== 'unknown';
        else if (spec.htfFilter.alignedOnly) htfOk = reg === need;
        else htfOk = reg === 'unknown' ? true : true;
      }
      const filtersOk = spec.filters.every(c => evalCondition(series, c, i));
      const entryEval = spec.entry.mode === 'ALL'
        ? spec.entry.conditions.every(c => evalCondition(series, c, i))
        : spec.entry.conditions.some(c => evalCondition(series, c, i));
      if (htfOk && filtersOk && entryEval) {
        const side: Direction = spec.direction === 'both'
          ? ((series.baseVal('emaFast', i) ?? 0) >= (series.baseVal('emaSlow', i) ?? 0) ? 'long' : 'short')
          : spec.direction;
        pending = { index: i, side };
      }
    }
  }

  if (active) {
    const last = rows.length - 1;
    (active as Signal).exit = rows[last].close; (active as Signal).exitIndex = last;
    (active as Signal).bars = last - (active as Signal).entryIndex + 1;
    (active as Signal).exitTime = rows[last].time + M5;
  }
  return signals;
}

export function runStrategySpec(candles: Candle[], spec: StrategySpec, h1Candles?: Candle[]): Signal[] {
  const rows = withIndicators(candles, 14, 20, 2, 14);
  return simulateStrategy(rows, spec, h1Candles);
}
