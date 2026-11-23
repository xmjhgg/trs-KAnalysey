import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = 'http://127.0.0.1:' + (process.env.TRS3_PORT || 4320);

async function waitServer() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) return; } catch { }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('服务未就绪：' + base);
}
const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(p + ' -> ' + r.status + ' ' + JSON.stringify(j)); return j; });
const get = p => fetch(base + p).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(p + ' -> ' + r.status + ' ' + JSON.stringify(j)); return j; });

async function main() {
  await waitServer();
  console.log('health ok');
  const m5csv = fs.readFileSync(path.join(root, 'runtime/seed/m5.csv'), 'utf8');
  const h1csv = fs.readFileSync(path.join(root, 'runtime/seed/h1.csv'), 'utf8');
  const m5 = await post('/api/market/datasets', { csv: m5csv, symbol: 'BTCUSDM', provider: 'uploaded', intervalMs: 300000, sourceFile: 'm5.csv' });
  const h1 = await post('/api/market/datasets', { csv: h1csv, symbol: 'BTCUSDM', provider: 'uploaded', intervalMs: 3600000, sourceFile: 'h1.csv' });
  console.log('datasets M5', m5.quality.rows, 'H1', h1.quality.rows);
  const cols = await get('/api/market/collections'); console.log('collections', cols.length);
  const series = await get(`/api/trend/series?datasetId=${m5.id}&limit=400`); console.log('series rows', series.rows.length);
  const anchor = series.rows[series.rows.length - 40].time;
  const j = await get(`/api/trend/judgment?datasetId=${m5.id}&anchor=${anchor}&htfDatasetId=${h1.id}`);
  console.log('judgment', j.direction, 'score', j.score, 'regime', j.regime, 'htf', j.htfContext?.regime, 'checks', j.checks.length);
  const prompt = await post('/api/ai/prompts', { datasetId: m5.id, anchor, htfDatasetId: h1.id, userJudgment: { bias: 'bullish', note: 'smoke' } });
  console.log('prompt', prompt.promptId.slice(0, 8), 'markdown length', prompt.markdown.length);
  const fake = JSON.stringify({ bias: 'bullish', confidence: 0.61, trendSummary: '冒烟测试结论', keyLevels: [{ label: 'VWAP', price: 30000 }], supports: ['EMA 多头排列'], risks: ['假突破'], invalidation: '跌破 VWAP' });
  const concl = await post('/api/ai/import', { promptId: prompt.promptId, text: fake });
  console.log('conclusion', concl.bias, 'backend', concl.backend);
  const spec = await post('/api/strategies/compose', { judgmentId: j.id, options: { stopAtr: 2, riskReward: 2, quantity: 0.1 } });
  console.log('spec', spec.id, 'valid', spec.valid, 'entryConditions', spec.spec.entry.conditions.length);
  const run = await post('/api/backtests', { datasetId: m5.id, specId: spec.id, htfDatasetId: h1.id, quantity: 0.1 });
  console.log('backtest signals', run.metrics.signals, 'closed', run.metrics.closed, 'netPnl', Number(run.metrics.netPnl).toFixed(2), 'equity', run.equity.length);
  const r1 = await post('/api/rounds', { title: 'round1', market: { datasetId: m5.id }, anchor, refs: { trendJudgmentId: j.id, aiConclusionId: concl.id, strategySpecId: spec.id, backtestRunId: run.id } });
  const r2 = await post('/api/rounds', { title: 'round2', market: { datasetId: m5.id }, anchor, refs: { trendJudgmentId: j.id } });
  const cmp = await get(`/api/rounds/compare?a=${r1.id}&b=${r2.id}`);
  console.log('compare judgment dir', JSON.stringify(cmp.diff.judgment?.direction));
  console.log('SMOKE OK');
}
main().catch(e => { console.error('SMOKE FAIL:', e.message); process.exit(1); });
