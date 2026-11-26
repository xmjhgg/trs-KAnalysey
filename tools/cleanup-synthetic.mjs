import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore } from '@trs3/adapters/persistence/store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = path.join(root, 'runtime');
const store = createStore(runtime);

const datasets = store.list('dataset');
const synthetic = datasets.filter(d => d.provider === 'uploaded' || ['m5.csv', 'h1.csv'].includes(d.sourceFile));
const removedIds = new Set();
for (const d of synthetic) {
  removedIds.add(d.id);
  store.remove('dataset', d.id);
  try { fs.rmSync(path.join(runtime, 'market/snapshots', d.id), { recursive: true, force: true }); } catch { }
}
try { fs.rmSync(path.join(runtime, 'seed'), { recursive: true, force: true }); } catch { }

// 清理由合成数据派生的分析结果（当前均为冒烟测试产物）
const resultKinds = ['run', 'resonance', 'trendJudgment', 'aiPrompt', 'aiConclusion', 'strategySpec', 'round'];
const cleared = {};
for (const kind of resultKinds) {
  const list = store.list(kind);
  for (const r of list) store.remove(kind, r.id);
  cleared[kind] = list.length;
}

const remaining = store.list('dataset').map(d => ({ id: d.id.slice(0, 10), provider: d.provider, symbol: d.symbol, intervalMs: d.intervalMs, rows: d.quality.rows, sourceFile: d.sourceFile }));
store.close();
console.log('removed synthetic datasets:', synthetic.map(d => d.sourceFile));
console.log('cleared result records:', JSON.stringify(cleared));
console.log('remaining datasets:', JSON.stringify(remaining, null, 1));
