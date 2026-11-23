const base = 'http://127.0.0.1:' + (process.env.TRS3_PORT || 4320);
async function waitServer() { for (let i = 0; i < 40; i++) { try { const r = await fetch(base + '/api/health'); if (r.ok) return; } catch { } await new Promise(r => setTimeout(r, 150)); } throw new Error('服务未就绪'); }
const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(p + ' -> ' + r.status + ' ' + JSON.stringify(j)); return j; });
const get = p => fetch(base + p).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(p + ' -> ' + r.status + ' ' + JSON.stringify(j)); return j; });

(async () => {
  await waitServer();
  const cols = await get('/api/market/collections');
  const m5 = cols.find(d => d.intervalMs === 300000);
  const h1 = cols.find(d => d.intervalMs === 3600000);
  if (!m5) throw new Error('缺少 M5 数据集');
  const series = await get(`/api/trend/series?datasetId=${m5.id}&limit=4000`);
  const rows = series.rows;
  const idxs = [300, 700, 1100, 1500, 1900].filter(i => i < rows.length);
  const marks = idxs.map(i => rows[i].time);
  const res = await post('/api/resonance/analyze', { datasetId: m5.id, marks, htfDatasetId: h1?.id ?? null, before: 30, after: 30 });
  console.log('resonance points', res.points.length, 'consensus', JSON.stringify(res.consensus));
  console.log('top commonalities:');
  res.commonalities.slice(0, 6).forEach(c => console.log(`  ${c.label}: ${c.value} · ${c.support}/${c.total} · ${(c.ratio * 100).toFixed(0)}%`));
  const pr = await post('/api/resonance/prompt', { datasetId: m5.id, marks, htfDatasetId: h1?.id ?? null, before: 30, after: 30, userNote: 'resonance smoke' });
  console.log('resonance prompt', pr.promptId.slice(0, 8), 'md length', pr.markdown.length);
  const fake = JSON.stringify({ bias: 'neutral', confidence: 0.55, trendSummary: '共振共性测试', keyLevels: [{ label: 'VWAP', price: 30000 }], supports: ['EMA 排列一致'], risks: ['存在分歧'], invalidation: '跌破关键位' });
  const concl = await post('/api/ai/import', { promptId: pr.promptId, text: fake });
  console.log('resonance conclusion imported', concl.bias, concl.backend);
  console.log('RESONANCE SMOKE OK');
})().catch(e => { console.error('RESONANCE SMOKE FAIL:', e.message); process.exit(1); });
