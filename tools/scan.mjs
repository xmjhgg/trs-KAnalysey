import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withIndicators } from '@trs3/core/indicators/base.ts';
import { computeTrendJudgment } from '@trs3/core/trend/judgment.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const csv = fs.readFileSync(path.join(root, 'runtime/seed/m5.csv'), 'utf8').trim().split('\n').slice(1);
const candles = csv.map(l => { const [time, open, high, low, close, volume] = l.split(',').map(Number); return { time, open, high, low, close, volume }; });
const rows = withIndicators(candles, 14, 20, 2, 14);
const counts = { long: 0, short: 0, neutral: 0 };
let sample = [];
for (let i = 60; i < rows.length; i += 25) {
  const j = computeTrendJudgment({ rows, index: i });
  counts[j.direction]++;
  if (j.direction !== 'neutral' && sample.length < 6) sample.push({ t: new Date(rows[i].time).toISOString(), dir: j.direction, score: j.score, regime: j.regime });
}
console.log('direction distribution:', JSON.stringify(counts));
console.log('non-neutral samples:', JSON.stringify(sample, null, 1));
