import type { Candle } from '../market/types.ts';
import { DEFAULT_EMA_STOCH, withTrendIndicators } from './trend.ts';

export type CciVwapConfig = {
  cciPeriod: number; threshold: number; vwapPeriod: number; deviationAtr: number;
  adxPeriod: number; adxMax: number; atrPeriod: number; stopAtr: number; rewardRisk: number; maxHoldBars: number;
};
export const DEFAULT_CCI_VWAP: CciVwapConfig = {
  cciPeriod: 20, threshold: 100, vwapPeriod: 48, deviationAtr: .5,
  adxPeriod: 14, adxMax: 25, atrPeriod: 14, stopAtr: 2, rewardRisk: 1, maxHoldBars: 36,
};
export type CciValues = { cci: number | null; vwap: number | null; adx: number | null; atr: number | null };

export function validCciVwap(c: CciVwapConfig) {
  return [c.cciPeriod, c.vwapPeriod, c.adxPeriod, c.atrPeriod, c.maxHoldBars].every(n => Number.isInteger(n) && n >= 2 && n <= 2000)
    && Number.isFinite(c.threshold) && c.threshold > 0 && Number.isFinite(c.deviationAtr) && c.deviationAtr >= 0
    && Number.isFinite(c.adxMax) && c.adxMax >= 0 && c.adxMax <= 100 && Number.isFinite(c.stopAtr) && c.stopAtr > 0 && Number.isFinite(c.rewardRisk) && c.rewardRisk > 0;
}

// CCI/VWAP over a fixed rolling window; Wilder ADX/ATR reused. All reset at gaps.
export function withCciIndicators(rows: Candle[], c: CciVwapConfig, intervalMs = 300000): CciValues[] {
  if (!validCciVwap(c)) throw new Error('CCI / VWAP 参数无效');
  const risk = withTrendIndicators(rows, { ...DEFAULT_EMA_STOCH, adxPeriod: c.adxPeriod, atrPeriod: c.atrPeriod }, intervalMs);
  let prices: number[] = [], volumes: number[] = [], weighted: number[] = [];
  return rows.map((r, i) => {
    if (i === 0 || r.time - rows[i - 1].time !== intervalMs) { prices = []; volumes = []; weighted = []; }
    const tp = (r.high + r.low + r.close) / 3; prices.push(tp); volumes.push(r.volume); weighted.push(tp * r.volume);
    let cci: number | null = null, vwap: number | null = null;
    if (prices.length >= c.cciPeriod) {
      const window = prices.slice(-c.cciPeriod), mean = window.reduce((a, b) => a + b, 0) / c.cciPeriod;
      const deviation = window.reduce((sum, p) => sum + Math.abs(p - mean), 0) / c.cciPeriod;
      cci = deviation > 0 ? (tp - mean) / (.015 * deviation) : 0;
    }
    if (prices.length >= c.vwapPeriod) {
      const volume = volumes.slice(-c.vwapPeriod).reduce((a, b) => a + b, 0);
      if (volume > 0) vwap = weighted.slice(-c.vwapPeriod).reduce((a, b) => a + b, 0) / volume;
    }
    return { cci, vwap, adx: risk[i].adx, atr: risk[i].atr } as CciValues;
  });
}
