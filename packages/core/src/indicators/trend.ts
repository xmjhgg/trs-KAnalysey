import type { Candle } from '../market/types.ts';

export type EmaStochConfig = {
  fastPeriod: number; slowPeriod: number; adxPeriod: number; adxMin: number;
  stochPeriod: number; smoothK: number; smoothD: number; pullbackLevel: number;
  atrPeriod: number; stopAtr: number; rewardRisk: number; maxHoldBars: number;
};
export const DEFAULT_EMA_STOCH: EmaStochConfig = {
  fastPeriod: 20, slowPeriod: 50, adxPeriod: 14, adxMin: 20,
  stochPeriod: 14, smoothK: 3, smoothD: 3, pullbackLevel: 30,
  atrPeriod: 14, stopAtr: 2, rewardRisk: 1, maxHoldBars: 36,
};
export type TrendValues = {
  emaFast: number | null; emaSlow: number | null; adx: number | null;
  plusDI: number | null; minusDI: number | null; k: number | null; d: number | null; atr: number | null;
};

export function validEmaStoch(c: EmaStochConfig) {
  return [c.fastPeriod, c.slowPeriod, c.adxPeriod, c.stochPeriod, c.smoothK, c.smoothD, c.atrPeriod, c.maxHoldBars].every(n => Number.isInteger(n) && n >= 1 && n <= 2000)
    && c.fastPeriod < c.slowPeriod && Number.isFinite(c.adxMin) && c.adxMin >= 0 && c.adxMin <= 100
    && Number.isFinite(c.pullbackLevel) && c.pullbackLevel > 0 && c.pullbackLevel < 50
    && Number.isFinite(c.stopAtr) && c.stopAtr > 0 && Number.isFinite(c.rewardRisk) && c.rewardRisk > 0;
}

// All smoothers restart at gaps; no future candles or partially formed periods are used.
export function withTrendIndicators(rows: Candle[], c: EmaStochConfig, intervalMs = 300000): TrendValues[] {
  if (!validEmaStoch(c)) throw new Error('EMA / ADX / Stochastic 参数无效');
  if (!Number.isInteger(intervalMs) || intervalMs <= 0) throw new Error('指标周期无效');
  let bars: Candle[] = [], rawK: number[] = [], smoothedK: number[] = [];
  let fast: number | null = null, slow: number | null = null, atr: number | null = null, adx: number | null = null;
  let trSeed = 0, dmTr = 0, plus = 0, minus = 0, dxSeed = 0, dxCount = 0;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  return rows.map((r, i) => {
    if (i === 0 || r.time - rows[i - 1].time !== intervalMs) {
      bars = []; rawK = []; smoothedK = []; fast = null; slow = null; atr = null; adx = null;
      trSeed = 0; dmTr = 0; plus = 0; minus = 0; dxSeed = 0; dxCount = 0;
    }
    bars.push(r); const n = bars.length, previous = bars[n - 2];
    if (n === c.fastPeriod) fast = mean(bars.map(b => b.close));
    else if (n > c.fastPeriod) fast = fast! + 2 / (c.fastPeriod + 1) * (r.close - fast!);
    if (n === c.slowPeriod) slow = mean(bars.map(b => b.close));
    else if (n > c.slowPeriod) slow = slow! + 2 / (c.slowPeriod + 1) * (r.close - slow!);
    const tr = previous ? Math.max(r.high - r.low, Math.abs(r.high - previous.close), Math.abs(r.low - previous.close)) : r.high - r.low;
    if (n <= c.atrPeriod) { trSeed += tr; if (n === c.atrPeriod) atr = trSeed / c.atrPeriod; }
    else atr = (atr! * (c.atrPeriod - 1) + tr) / c.atrPeriod;
    let plusDI: number | null = null, minusDI: number | null = null;
    if (previous) {
      const up = r.high - previous.high, down = previous.low - r.low;
      const pdm = up > down && up > 0 ? up : 0, mdm = down > up && down > 0 ? down : 0;
      if (n <= c.adxPeriod + 1) { dmTr += tr; plus += pdm; minus += mdm; }
      else { dmTr = dmTr - dmTr / c.adxPeriod + tr; plus = plus - plus / c.adxPeriod + pdm; minus = minus - minus / c.adxPeriod + mdm; }
      if (n >= c.adxPeriod + 1) {
        plusDI = dmTr > 0 ? 100 * plus / dmTr : 0; minusDI = dmTr > 0 ? 100 * minus / dmTr : 0;
        const dx = plusDI + minusDI > 0 ? 100 * Math.abs(plusDI - minusDI) / (plusDI + minusDI) : 0;
        if (dxCount < c.adxPeriod) { dxSeed += dx; dxCount++; if (dxCount === c.adxPeriod) adx = dxSeed / c.adxPeriod; }
        else adx = (adx! * (c.adxPeriod - 1) + dx) / c.adxPeriod;
      }
    }
    let k: number | null = null, d: number | null = null;
    if (n >= c.stochPeriod) {
      const window = bars.slice(-c.stochPeriod), high = Math.max(...window.map(b => b.high)), low = Math.min(...window.map(b => b.low));
      rawK.push(high > low ? 100 * (r.close - low) / (high - low) : 50);
      if (rawK.length >= c.smoothK) { k = mean(rawK.slice(-c.smoothK)); smoothedK.push(k); if (smoothedK.length >= c.smoothD) d = mean(smoothedK.slice(-c.smoothD)); }
    }
    return { emaFast: fast, emaSlow: slow, adx, plusDI, minusDI, k, d, atr } as TrendValues;
  });
}
