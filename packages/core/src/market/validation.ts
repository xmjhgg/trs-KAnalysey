import type { Candle } from './types.ts';

export function timestamp(value: string | number): number {
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const n = Number(value);
    return n < 10_000_000_000 ? n * 1000 : n;
  }
  if (!/(Z|[+-]\d\d:\d\d)$/i.test(String(value))) throw new Error('时间必须包含 UTC 时区或偏移');
  const n = Date.parse(String(value));
  if (!Number.isFinite(n)) throw new Error('时间格式无效');
  return n;
}

export function validateCandles(rows: Candle[], intervalMs = 300000) {
  if (!rows.length) throw new Error('行情为空');
  let gaps = 0;
  rows.forEach((r, i) => {
    if (![r.time, r.open, r.high, r.low, r.close, r.volume].every(Number.isFinite) || r.time % intervalMs ||
      r.low <= 0 || r.high < Math.max(r.open, r.close) || r.low > Math.min(r.open, r.close) || r.volume < 0) {
      throw new Error(`第 ${i + 1} 根K线无效`);
    }
    if (i && r.time <= rows[i - 1].time) throw new Error('行情时间重复或未排序');
    if (i) gaps += (r.time - rows[i - 1].time) / intervalMs - 1;
  });
  if (rows.at(-1)!.time + intervalMs > Date.now()) throw new Error('仅接受已收盘K线');
  return { rows: rows.length, gaps, start: rows[0].time, endExclusive: rows.at(-1)!.time + intervalMs };
}
