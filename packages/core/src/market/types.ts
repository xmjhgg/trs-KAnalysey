export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

export type IndicatorRow = Candle & {
  rsi: number | null;
  mid: number | null;
  upper: number | null;
  lower: number | null;
  macd: number;
  macdSignal: number;
  macdHist: number;
  atr: number | null;
};

export const M5 = 300000;
export const H1 = 3600000;
