import type { Candle, IndicatorRow } from '../market/types.ts';

export function withIndicators(data: Candle[], rsiPeriod: number, bbPeriod: number, bbDev: number, atrPeriod = 14): IndicatorRow[] {
  let averageGain = 0;
  let averageLoss = 0;
  let ema12: number | null = null;
  let ema26: number | null = null;
  let macdSignal: number | null = null;
  let atrSeed = 0;
  let atr: number | null = null;
  let segmentIndex = 0;
  let segmentCloses: number[] = [];

  return data.map((candle, i) => {
    const contiguous = i === 0 || candle.time - data[i - 1].time === 5 * 60 * 1000;
    if (!contiguous) {
      averageGain = 0; averageLoss = 0; ema12 = null; ema26 = null; macdSignal = null;
      atrSeed = 0; atr = null; segmentIndex = 0; segmentCloses = [];
    }
    segmentCloses.push(candle.close);

    let rsi: number | null = null;
    if (segmentIndex > 0) {
      const delta = candle.close - data[i - 1].close;
      const gain = Math.max(delta, 0);
      const loss = Math.max(-delta, 0);
      if (segmentIndex <= rsiPeriod) {
        averageGain += gain / rsiPeriod;
        averageLoss += loss / rsiPeriod;
      } else {
        averageGain = (averageGain * (rsiPeriod - 1) + gain) / rsiPeriod;
        averageLoss = (averageLoss * (rsiPeriod - 1) + loss) / rsiPeriod;
      }
      if (segmentIndex >= rsiPeriod) rsi = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
    }

    let mid: number | null = null;
    let upper: number | null = null;
    let lower: number | null = null;
    if (segmentCloses.length >= bbPeriod) {
      const window = segmentCloses.slice(-bbPeriod);
      mid = window.reduce((sum, value) => sum + value, 0) / bbPeriod;
      const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - mid!) ** 2, 0) / bbPeriod);
      upper = mid + deviation * bbDev;
      lower = mid - deviation * bbDev;
    }

    ema12 = ema12 == null ? candle.close : ema12 + 2 / 13 * (candle.close - ema12);
    ema26 = ema26 == null ? candle.close : ema26 + 2 / 27 * (candle.close - ema26);
    const macd = ema12 - ema26;
    macdSignal = macdSignal == null ? macd : macdSignal + 2 / 10 * (macd - macdSignal);
    const previousClose = segmentIndex > 0 ? data[i - 1].close : candle.close;
    const trueRange = Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
    if (segmentIndex < atrPeriod) {
      atrSeed += trueRange;
      if (segmentIndex === atrPeriod - 1) atr = atrSeed / atrPeriod;
    } else {
      atr = ((atr ?? trueRange) * (atrPeriod - 1) + trueRange) / atrPeriod;
    }
    segmentIndex += 1;
    return { ...candle, rsi, mid, upper, lower, macd, macdSignal, macdHist: macd - macdSignal, atr };
  });
}
