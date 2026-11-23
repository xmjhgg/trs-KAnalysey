import type { IndicatorRow } from '../market/types.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '../indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '../indicators/cci.ts';
import { computeTrendJudgment } from '../trend/judgment.ts';
import type { HtfContext } from '../trend/types.ts';

const finite = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const mean = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
const bucket = (v: number | null, edges: [number, string][], tail: string): string | null => {
  if (!finite(v)) return null;
  for (const [edge, label] of edges) if (v < edge) return label;
  return tail;
};

export type ResonancePoint = {
  time: number;
  index: number;
  direction: 'long' | 'short' | 'neutral';
  regime: string;
  score: number;
  features: Record<string, string | null>;
  numeric: { rsiStart: number | null; rsiEnd: number | null; adx: number | null; percentB: number | null; macdHist: number | null; volRatio: number | null };
  hints: string[];
  aligned: { offset: number; ret: number | null; rsi: number | null; macdHist: number | null; percentB: number | null }[];
};

export type Commonality = { feature: string; label: string; value: string; support: number; total: number; ratio: number };

export type ResonanceResult = {
  before: number; after: number;
  points: ResonancePoint[];
  commonalities: Commonality[];
  consensus: { direction: 'long' | 'short' | 'neutral'; regime: string; confluence: number };
  engineHash: string;
};

const FEATURES: { key: string; label: string }[] = [
  { key: 'direction', label: '方向' },
  { key: 'regime', label: '区制' },
  { key: 'emaOrder', label: 'EMA排列' },
  { key: 'vwapSide', label: 'VWAP位置' },
  { key: 'adxBucket', label: 'ADX强度' },
  { key: 'percentBBucket', label: '布林位置' },
  { key: 'macdHistSign', label: 'MACD柱符号' },
  { key: 'macdHistTrend', label: 'MACD柱趋势' },
  { key: 'rsiTrend', label: 'RSI趋势' },
  { key: 'volTrend', label: '量能' },
  { key: 'htfRegime', label: 'H1区制' },
];

export function computeResonance(args: {
  rows: IndicatorRow[];
  marks: number[];
  before?: number;
  after?: number;
  htfByMark?: Map<number, HtfContext | null>;
}): ResonanceResult {
  const { rows } = args;
  const before = Math.max(5, Math.min(200, args.before ?? 30));
  const after = Math.max(5, Math.min(200, args.after ?? 30));
  const htfByMark = args.htfByMark ?? new Map();
  const trend = withTrendIndicators(rows, DEFAULT_EMA_STOCH);
  const cci = withCciIndicators(rows, DEFAULT_CCI_VWAP);
  const marks = [...new Set(args.marks)].filter(m => Number.isFinite(m)).sort((a, b) => a - b);

  const points: ResonancePoint[] = [];
  for (const time of marks) {
    let idx = rows.findIndex(r => r.time === time);
    if (idx < 0) { for (let i = 0; i < rows.length; i++) { if (rows[i].time <= time) idx = i; else break; } }
    if (idx < 0) continue;
    const htf = htfByMark.get(time) ?? null;
    const j = computeTrendJudgment({ rows, index: idx, htf });
    const t = trend[idx], c = cci[idx], r = rows[idx];
    const percentB = finite(r.upper) && finite(r.lower) && r.upper !== r.lower ? (r.close - r.lower) / (r.upper - r.lower) : null;
    const start = Math.max(0, idx - before), end = Math.min(rows.length - 1, idx + after);
    const rsiStart = rows[start]?.rsi ?? null, rsiEnd = rows[end]?.rsi ?? null;
    const rsiSlope = finite(rsiStart) && finite(rsiEnd) ? rsiEnd! - rsiStart! : null;
    const macdHistEnd = r.macdHist, macdHistStart = rows[start]?.macdHist ?? null;
    const macdHistTrend = finite(macdHistEnd) && finite(macdHistStart)
      ? (macdHistEnd! - macdHistStart! > 1e-9 ? '走升' : macdHistEnd! - macdHistStart! < -1e-9 ? '走弱' : '走平') : null;
    const winVol = mean(rows.slice(start, end + 1).map(x => x.volume));
    const priorStart = Math.max(0, start - (before || 20));
    const priorVol = mean(rows.slice(priorStart, start).map(x => x.volume));
    const volRatio = finite(winVol) && finite(priorVol) && priorVol! > 0 ? winVol! / priorVol! : null;

    const features: Record<string, string | null> = {
      direction: j.direction,
      regime: j.regime,
      emaOrder: finite(t.emaFast) && finite(t.emaSlow) ? (t.emaFast! > t.emaSlow! ? '多头排列' : '空头排列') : null,
      vwapSide: finite(c.vwap) ? (r.close > c.vwap! ? 'VWAP上方' : 'VWAP下方') : null,
      adxBucket: bucket(t.adx, [[20, '弱(<20)'], [30, '中(20-30)']], '强(≥30)'),
      percentBBucket: bucket(percentB, [[0.2, '下轨(<0.2)'], [0.8, '中部']], '上轨(>0.8)'),
      macdHistSign: finite(macdHistEnd) ? (macdHistEnd! > 0 ? '正柱' : macdHistEnd! < 0 ? '负柱' : '零') : null,
      macdHistTrend,
      rsiTrend: finite(rsiSlope) ? (rsiSlope! > 2 ? '上行' : rsiSlope! < -2 ? '下行' : '走平') : null,
      volTrend: finite(volRatio) ? (volRatio! >= 1.1 ? '放量' : volRatio! <= 0.9 ? '缩量' : '平量') : null,
      htfRegime: htf ? htf.regime : null,
    };

    const aligned: ResonancePoint['aligned'] = [];
    const baseClose = rows[idx].close;
    for (let off = -before; off <= after; off++) {
      const k = idx + off;
      if (k < 0 || k >= rows.length) { aligned.push({ offset: off, ret: null, rsi: null, macdHist: null, percentB: null }); continue; }
      const rr = rows[k];
      const pb = finite(rr.upper) && finite(rr.lower) && rr.upper !== rr.lower ? (rr.close - rr.lower) / (rr.upper - rr.lower) : null;
      aligned.push({ offset: off, ret: baseClose ? rr.close / baseClose - 1 : null, rsi: rr.rsi, macdHist: rr.macdHist, percentB: pb });
    }

    points.push({
      time, index: idx, direction: j.direction, regime: j.regime, score: j.score,
      features,
      numeric: { rsiStart, rsiEnd, adx: t.adx, percentB, macdHist: macdHistEnd, volRatio },
      hints: j.patternHints ?? [],
      aligned,
    });
  }

  // 跨点位共性统计
  const commonalities: Commonality[] = [];
  const ratios: number[] = [];
  for (const f of FEATURES) {
    const values = points.map(p => p.features[f.key]).filter((v): v is string => v != null);
    if (values.length < 2) continue;
    const count = new Map<string, number>();
    for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
    let best: [string, number] = ['', 0];
    for (const [v, n] of count) if (n > best[1]) best = [v, n];
    const ratio = best[1] / values.length;
    ratios.push(ratio);
    commonalities.push({ feature: f.key, label: f.label, value: best[0], support: best[1], total: values.length, ratio });
  }
  commonalities.sort((a, b) => b.ratio - a.ratio);

  const dirCount = new Map<string, number>();
  for (const p of points) dirCount.set(p.direction, (dirCount.get(p.direction) ?? 0) + 1);
  let consensusDir: 'long' | 'short' | 'neutral' = 'neutral';
  let bestDir = 0;
  for (const [d, n] of dirCount) if (n > bestDir) { bestDir = n; consensusDir = d as 'long' | 'short' | 'neutral'; }
  const regimeCount = new Map<string, number>();
  for (const p of points) regimeCount.set(p.regime, (regimeCount.get(p.regime) ?? 0) + 1);
  let consensusRegime = 'range', bestReg = 0;
  for (const [rg, n] of regimeCount) if (n > bestReg) { bestReg = n; consensusRegime = rg; }

  const confluence = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0;

  return {
    before, after, points, commonalities,
    consensus: { direction: consensusDir, regime: consensusRegime, confluence: Math.round(confluence * 1000) / 10 },
    engineHash: 'resonance-engine-v1',
  };
}
