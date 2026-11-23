import { readCsv } from './csv.mjs';
import { timestamp, validateCandles } from '@trs3/core/market/validation.ts';

export function parseMarketCsv(csv, intervalMs = 300000) {
  const { headers, rows } = readCsv(csv);
  const timeField = headers.includes('timestamp_ms') ? 'timestamp_ms' : 'time';
  if (![timeField, 'open', 'high', 'low', 'close'].every(k => headers.includes(k))) throw new Error('行情需要 timestamp_ms/time 和 OHLC 列');
  const candles = rows.map((r, i) => {
    if (['open', 'high', 'low', 'close'].some(k => !r[k])) throw new Error(`第 ${i + 2} 行价格为空`);
    return { time: timestamp(r[timeField]), open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: r.volume ? Number(r.volume) : 0 };
  }).sort((a, b) => a.time - b.time);
  return { candles, quality: validateCandles(candles, intervalMs) };
}
