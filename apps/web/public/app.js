import { drawMain, drawPane, drawEquity, drawOverlay, indexFromEvent } from './chart.js';

const $ = id => document.getElementById(id);
const API = async (path, opt) => {
  const res = await fetch(path, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
};
const post = (path, body) => API(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });

const OVERLAYS = [
  { key: 'emaFast', color: '#58dec2' },
  { key: 'emaSlow', color: '#f2bd5a' },
  { key: 'vwap', color: '#b78cff' },
  { key: 'bbUpper', color: 'rgba(76,201,240,.7)', dash: [4, 4] },
  { key: 'bbLower', color: 'rgba(76,201,240,.7)', dash: [4, 4] },
];
const PANES = [
  { key: 'volume', label: 'Volume', bars: { key: 'volume' }, zero: true },
  { key: 'macd', label: 'MACD(12,26,9)', lines: [{ key: 'macd', color: '#4cc9f0' }, { key: 'macdSignal', color: '#f2bd5a' }], bars: { key: 'macdHist' }, zero: true },
  { key: 'rsi', label: 'RSI(14)', lines: [{ key: 'rsi', color: '#4cc9f0' }], bands: [{ value: 30 }, { value: 70 }], range: [0, 100] },
  { key: 'adx', label: 'ADX/±DI(14)', lines: [{ key: 'adx', color: '#f2bd5a' }, { key: 'plusDI', color: '#3ed598' }, { key: 'minusDI', color: '#ff6b6b' }], bands: [{ value: 20 }] },
  { key: 'stoch', label: 'Stoch(14,3,3)', lines: [{ key: 'stochK', color: '#4cc9f0' }, { key: 'stochD', color: '#f2bd5a' }], bands: [{ value: 20 }, { value: 80 }], range: [0, 100] },
  { key: 'cci', label: 'CCI(20)', lines: [{ key: 'cci', color: '#58dec2' }], bands: [{ value: 100 }, { value: -100 }], zero: true },
  { key: 'atr', label: 'ATR(14)', lines: [{ key: 'atr', color: '#ca9cff' }] },
];
const RES_COLORS = ['#58dec2', '#4cc9f0', '#f2bd5a', '#ca9cff', '#ff9f68', '#83b8ff', '#b78cff', '#3ed598', '#ff6b6b', '#e6c678'];

const state = {
  rows: [], view: { start: 0, count: 180 }, hoverLocal: null, hoverY: null,
  m5: '', h1: '', anchorTime: null,
  judgment: null, userJudgment: null, prompt: null, conclusion: null, specRecord: null, run: null,
  marks: [], resonanceMode: false, resonance: null,
  paneRefs: [],
};

function status(msg, err = false) { const el = $('status'); el.textContent = msg || ''; el.className = 'status' + (err ? ' err' : ''); }

function buildPanes() {
  const col = $('indicatorCol'); col.innerHTML = ''; state.paneRefs = [];
  for (const p of PANES) {
    const wrap = document.createElement('div'); wrap.className = 'pane';
    const head = document.createElement('div'); head.className = 'pane-head';
    const name = document.createElement('span'); name.textContent = p.label;
    const val = document.createElement('span');
    head.append(name, val);
    const canvas = document.createElement('canvas');
    wrap.append(head, canvas); col.append(wrap);
    state.paneRefs.push({ pane: p, canvas, val });
  }
}

function visibleRows() { return state.rows.slice(state.view.start, state.view.start + state.view.count); }

function render() {
  if (!state.rows.length) return;
  const visible = visibleRows();
  drawMain($('mainChart'), visible, OVERLAYS, { anchorTime: state.anchorTime, hoverIndex: state.hoverLocal, hoverY: state.hoverY, marks: state.marks });
  for (const ref of state.paneRefs) {
    drawPane(ref.canvas, visible, ref.pane, { hoverIndex: state.hoverLocal });
    const key = ref.pane.lines?.[0]?.key ?? ref.pane.bars?.key;
    const last = visible[visible.length - 1]?.[key];
    ref.val.textContent = last == null || !Number.isFinite(last) ? '—' : Number(last).toFixed(2);
  }
}

async function loadDatasets() {
  try {
    const all = await API('/api/market/collections');
    const m5 = all.filter(d => d.intervalMs === 300000);
    const h1 = all.filter(d => d.intervalMs === 3600000);
    fillSelect($('m5Select'), m5.map(d => ({ v: d.id, t: `${d.symbol} ${new Date(d.quality.start).toISOString().slice(0, 10)}~${new Date(d.quality.endExclusive).toISOString().slice(0, 10)} (${d.quality.rows})` })));
    fillSelect($('h1Select'), h1.map(d => ({ v: d.id, t: `${d.symbol} H1 (${d.quality.rows})` })), '（无）');
    if (!m5.length) status('暂无 M5 行情：请下载 Exness BTCUSDm 或导入 CSV', true);
    else status(`已加载 ${m5.length} 个 M5 数据集`);
  } catch (e) { status(e.message, true); }
}
function fillSelect(sel, items, emptyLabel) {
  sel.innerHTML = '';
  if (emptyLabel) { const o = document.createElement('option'); o.value = ''; o.textContent = emptyLabel; sel.append(o); }
  for (const it of items) { const o = document.createElement('option'); o.value = it.v; o.textContent = it.t; sel.append(o); }
}

async function loadSeries() {
  const id = $('m5Select').value; if (!id) return;
  state.m5 = id; state.h1 = $('h1Select').value || '';
  status('加载中…');
  try {
    const resp = await API(`/api/trend/series?datasetId=${encodeURIComponent(id)}&limit=5000`);
    state.rows = resp.rows || [];
    state.view = { start: Math.max(0, state.rows.length - 180), count: 180 };
    resetDownstream(); state.anchorTime = null; state.hoverLocal = null;
    state.marks = []; state.resonance = null; renderResPoints();
    render();
    $('chartHint').style.display = 'none';
    status(`已加载 ${state.rows.length} 根 M5`);
  } catch (e) { status(e.message, true); }
}

function resetDownstream() {
  state.judgment = null; state.userJudgment = null; state.prompt = null; state.conclusion = null; state.specRecord = null; state.run = null;
  $('judgmentMeta').textContent = '未设置 T0'; $('judgmentChecks').innerHTML = ''; $('judgmentLevels').innerHTML = ''; $('userChecks').innerHTML = '';
  $('promptText').value = ''; $('aiImportText').value = ''; $('aiConclusion').innerHTML = '';
  $('strategySpec').textContent = '尚无策略草案'; $('backtestSummary').textContent = '尚无回测结果'; $('tradesTable').innerHTML = '';
  ['buildPromptBtn', 'traecliBtn', 'importAiBtn', 'composeBtn', 'runBacktestBtn', 'saveRoundBtn', 'resPromptBtn'].forEach(id => { const el = $(id); if (el) el.disabled = true; });
  $('downloadPromptLink').classList.add('disabled'); $('downloadPromptLink').href = '#';
}

async function setAnchor(time) {
  state.anchorTime = time; render();
  const htf = state.h1 ? `&htfDatasetId=${encodeURIComponent(state.h1)}` : '';
  try {
    const j = await API(`/api/trend/judgment?datasetId=${encodeURIComponent(state.m5)}&anchor=${time}${htf}`);
    state.judgment = j;
    renderJudgment(j);
    $('buildPromptBtn').disabled = false; $('composeBtn').disabled = false; $('saveRoundBtn').disabled = false;
    status(`T0 = ${new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} 判断完成`);
  } catch (e) { status(e.message, true); }
}

function tag(cls, text) { return `<span class="tag ${cls}">${text}</span>`; }
function dirCls(d) { return d === 'long' ? 'long' : d === 'short' ? 'short' : 'neutral'; }

function renderJudgment(j) {
  const htf = j.htfContext ? `｜H1:${j.htfContext.regime} ADX ${j.htfContext.adx?.toFixed(1) ?? '—'} RSI ${j.htfContext.rsi?.toFixed(1) ?? '—'}` : '';
  $('judgmentMeta').innerHTML = `${tag(dirCls(j.direction), j.direction)} 评分 <b>${j.score}</b>｜regime ${j.regime}${htf}<br/>时点 ${new Date(j.anchor).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}｜规则 ${j.ruleVersion}`;
  $('judgmentChecks').innerHTML = j.checks.map(c => `<div class="check ${c.state}" title="${c.evidence}">${c.id} · ${c.group}</div>`).join('');
  $('judgmentLevels').innerHTML = j.keyLevels.map(k => `${k.label}: <b>${Number(k.price).toFixed(2)}</b>`).join('　');
  $('userChecks').innerHTML = j.checks.map(c => `<div class="check user ${c.state === 'matched' ? 'on' : ''}" data-key="${c.id}">${c.id}${c.state === 'matched' ? ' ✓' : ''}</div>`).join('');
  document.querySelectorAll('#userChecks .check.user').forEach(el => el.addEventListener('click', () => el.classList.toggle('on')));
  $('userBias').value = j.direction === 'long' ? 'bullish' : j.direction === 'short' ? 'bearish' : 'neutral';
}

function buildUserJudgment() {
  const checks = [...document.querySelectorAll('#userChecks .check.user')].map(el => ({ key: el.dataset.key, label: el.dataset.key, checked: el.classList.contains('on'), note: '' }));
  return { anchor: state.anchorTime, bias: $('userBias').value, checks, keyLevels: state.judgment?.keyLevels ?? [], annotations: [], note: $('userNote').value, version: 1, createdAt: new Date().toISOString() };
}

function renderConclusion(c) {
  const levels = (c.keyLevels || []).map(k => `${k.label} ${Number(k.price).toFixed(2)}`).join('　');
  $('aiConclusion').innerHTML = `<div>${tag(dirCls(c.bias === 'bullish' ? 'long' : c.bias === 'bearish' ? 'short' : 'neutral'), c.bias)} 置信度 <b>${(c.confidence * 100).toFixed(0)}%</b>｜后端 ${c.backend}</div>
    <div><b>趋势总结</b>：${escapeHtml(c.trendSummary)}</div>
    <div><b>关键位</b>：${levels || '—'}</div>
    <div><b>支撑</b>：${(c.supports || []).map(escapeHtml).join('；') || '—'}</div>
    <div><b>风险</b>：${(c.risks || []).map(escapeHtml).join('；') || '—'}</div>
    <div><b>失效条件</b>：${escapeHtml(c.invalidation || '—')}</div>
    <div class="muted">promptHash ${c.promptHash?.slice(0, 12)}… outputHash ${c.outputHash?.slice(0, 12)}…</div>`;
}
function escapeHtml(s) { return String(s ?? '').replace(/[&<>]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m])); }

async function buildPrompt() {
  if (!state.judgment) return;
  status('生成提示词…');
  try {
    const resp = await post('/api/ai/prompts', { datasetId: state.m5, anchor: state.anchorTime, htfDatasetId: state.h1 || null, userJudgment: buildUserJudgment() });
    state.prompt = resp;
    $('promptText').value = resp.markdown;
    $('aiPromptMsg').textContent = `promptId ${resp.promptId.slice(0, 10)}… · ${resp.promptVersion}`;
    const link = $('downloadPromptLink'); link.href = `/api/ai/prompts/${resp.promptId}/download`; link.classList.remove('disabled');
    $('traecliBtn').disabled = false; $('importAiBtn').disabled = false;
    status('提示词已生成：可下载复制给任意 AI，或直接 traecli 运行，或导入结果');
  } catch (e) { status(e.message, true); }
}

async function runTraecli() {
  if (!state.prompt) return;
  status('traecli 运行中…（可能需要配置 TRS3_TRAECLI_BIN/ARGS）');
  try { const c = await post('/api/ai/traecli', { promptId: state.prompt.promptId }); state.conclusion = c; renderConclusion(c); status('traecli 结论已入库'); }
  catch (e) { status('traecli 失败：' + e.message, true); }
}
async function importAi() {
  if (!state.prompt) return;
  try { const c = await post('/api/ai/import', { promptId: state.prompt.promptId, text: $('aiImportText').value }); state.conclusion = c; renderConclusion(c); status('AI 结论已导入并校验通过'); }
  catch (e) { status(e.message, true); }
}

async function composeStrategy() {
  if (!state.judgment) return;
  try {
    const rec = await post('/api/strategies/compose', { judgmentId: state.judgment.id, options: { stopAtr: Number($('optStopAtr').value), riskReward: Number($('optRR').value), quantity: Number($('optQty').value) } });
    state.specRecord = rec;
    $('strategySpec').textContent = JSON.stringify({ id: rec.id, valid: rec.valid, errors: rec.errors, spec: rec.spec }, null, 2);
    $('runBacktestBtn').disabled = !rec.valid;
    status(rec.valid ? '策略草案已生成（已校验）' : '策略草案未通过校验：' + rec.errors.join('；'));
  } catch (e) { status(e.message, true); }
}

async function runBacktest() {
  if (!state.specRecord) return;
  status('回测运行中…');
  try { const run = await post('/api/backtests', { datasetId: state.m5, specId: state.specRecord.id, htfDatasetId: state.h1 || null, quantity: Number($('optQty').value) }); state.run = run; renderBacktest(run); switchTab('backtest'); status('回测完成'); }
  catch (e) { status(e.message, true); }
}

function renderBacktest(run) {
  const m = run.metrics || {};
  const cell = (k, v) => `<div class="check">${k}: <b>${typeof v === 'number' ? v.toFixed(2) : v ?? '—'}</b></div>`;
  $('backtestSummary').innerHTML = `<div class="checks">${[
    cell('信号', m.signals), cell('已平仓', m.closed), cell('胜率%', m.grossWinRate), cell('净胜率%', m.netWinRate),
    cell('毛收益', m.grossPnl), cell('净收益', m.netPnl), cell('盈亏比', m.netProfitFactor), cell('最大回撤', m.maxClosedDrawdown),
    cell('压力净收益', m.stressNetPnl), cell('多头', m.long?.count), cell('空头', m.short?.count),
  ].join('')}</div>`;
  drawEquity($('equityChart'), run.equity || []);
  const rows = (run.signals || []).slice(0, 200);
  $('tradesTable').innerHTML = `<table><thead><tr><th>#</th><th>方向</th><th>入场</th><th>出场</th><th>点数</th><th>结果</th><th>原因</th></tr></thead><tbody>${
    rows.map((s, i) => `<tr><td>${i + 1}</td><td>${s.direction}</td><td>${Number(s.entry).toFixed(2)}</td><td>${Number(s.exit).toFixed(2)}</td><td>${s.pnlPoints == null ? '—' : Number(s.pnlPoints).toFixed(2)}</td><td>${s.outcome}</td><td>${s.exitReason ?? ''}</td></tr>`).join('')
  }</tbody></table>`;
}

// ---------- 多点共振 ----------
function toggleResonanceMode() {
  state.resonanceMode = !state.resonanceMode;
  const btn = $('resMarkToggle');
  btn.textContent = '开始选点：' + (state.resonanceMode ? '开' : '关');
  btn.classList.toggle('on', state.resonanceMode);
  const hint = $('chartHint');
  hint.style.display = state.resonanceMode ? 'block' : 'none';
  if (state.resonanceMode) hint.textContent = '共振选点模式：点击 K 线点位加入/移出共振集合（≥2）';
}
function toggleMark(time) {
  const i = state.marks.indexOf(time);
  if (i >= 0) state.marks.splice(i, 1); else state.marks.push(time);
  state.marks.sort((a, b) => a - b);
  renderResPoints(); render();
}
function renderResPoints() {
  const el = $('resPoints'); if (!el) return;
  el.innerHTML = state.marks.length
    ? state.marks.map((t, idx) => `<span class="check user on" data-time="${t}">#${idx + 1} ${new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} ✕</span>`).join('')
    : '<span class="muted">尚未选点</span>';
  el.querySelectorAll('[data-time]').forEach(c => c.addEventListener('click', () => toggleMark(Number(c.dataset.time))));
  $('runResonanceBtn').disabled = state.marks.length < 2;
}
async function runResonance() {
  if (state.marks.length < 2) return;
  status('共振分析中…');
  try {
    const r = await post('/api/resonance/analyze', { datasetId: state.m5, marks: state.marks, htfDatasetId: state.h1 || null, before: Number($('resBefore').value), after: Number($('resAfter').value) });
    state.resonance = r; renderResonance(r); $('resPromptBtn').disabled = false;
    const strong = r.commonalities.filter(c => c.ratio >= 0.6).length;
    status(`共振完成：${r.points.length} 个点位，强共性 ${strong} 项`);
  } catch (e) { status(e.message, true); }
}
function renderResonance(r) {
  const c = r.consensus || {};
  $('resConsensus').innerHTML = `${tag(dirCls(c.direction), c.direction)} 区制 ${c.regime}｜共振度 <b>${c.confluence}</b>%｜点位 ${r.points.length}｜窗口 ±${r.before}/${r.after} 根`;
  $('resCommon').innerHTML = r.commonalities.map(cm => {
    const strong = cm.ratio >= 0.6;
    return `<div class="check ${strong ? 'matched' : ''}" style="margin:2px 0">${cm.label}: <b>${cm.value}</b> · ${cm.support}/${cm.total} · ${(cm.ratio * 100).toFixed(0)}%</div>`;
  }).join('') || '无足够样本';
  const priceSeries = r.points.map((p, i) => ({ color: RES_COLORS[i % RES_COLORS.length], values: p.aligned.map(a => a.ret == null ? null : a.ret * 100) }));
  const rsiSeries = r.points.map((p, i) => ({ color: RES_COLORS[i % RES_COLORS.length], values: p.aligned.map(a => a.rsi) }));
  drawOverlay($('resPriceChart'), priceSeries, { zero: true, label: '收益% (T0=0)' });
  drawOverlay($('resRsiChart'), rsiSeries, { label: 'RSI' });
}
async function resPrompt() {
  if (!state.resonance) return;
  try {
    const resp = await post('/api/resonance/prompt', { datasetId: state.m5, marks: state.marks, htfDatasetId: state.h1 || null, before: Number($('resBefore').value), after: Number($('resAfter').value), userNote: $('userNote').value });
    state.prompt = resp;
    $('promptText').value = resp.markdown;
    $('aiPromptMsg').textContent = `共振提示词 promptId ${resp.promptId.slice(0, 10)}… · ${resp.promptVersion}`;
    const link = $('downloadPromptLink'); link.href = `/api/ai/prompts/${resp.promptId}/download`; link.classList.remove('disabled');
    $('traecliBtn').disabled = false; $('importAiBtn').disabled = false;
    switchTab('ai'); status('共振提示词已生成：可下载/导入 AI 结果');
  } catch (e) { status(e.message, true); }
}

async function saveRound() {
  try {
    const r = await post('/api/rounds', {
      title: `T0 ${new Date(state.anchorTime).toISOString()}`,
      market: { datasetId: state.m5, htfDatasetId: state.h1 || null }, anchor: state.anchorTime,
      refs: { trendJudgmentId: state.judgment?.id, aiConclusionId: state.conclusion?.id, strategySpecId: state.specRecord?.id, backtestRunId: state.run?.id },
    });
    $('roundMsg').textContent = `已保存轮次 ${r.id.slice(0, 8)}…`;
    await loadRounds();
  } catch (e) { $('roundMsg').textContent = e.message; }
}
async function loadRounds() {
  const rounds = await API('/api/rounds');
  const opts = rounds.map(r => ({ v: r.id, t: `${r.title} · ${r.id.slice(0, 6)}` }));
  fillSelect($('roundA'), opts); fillSelect($('roundB'), opts);
}
async function compareRounds() {
  const a = $('roundA').value, b = $('roundB').value;
  if (!a || !b) { $('compareOut').textContent = '请选择两个轮次'; return; }
  try { const r = await API(`/api/rounds/compare?a=${a}&b=${b}`); $('compareOut').textContent = JSON.stringify(r.diff, null, 2); }
  catch (e) { $('compareOut').textContent = e.message; }
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
  $('tab-' + name).classList.remove('hidden');
  if (name === 'resonance' && state.resonance) renderResonance(state.resonance);
}

function bind() {
  $('loadBtn').addEventListener('click', loadSeries);
  $('downloadBtn').addEventListener('click', async () => {
    const s = $('dlStart').value, e = $('dlEnd').value;
    if (!s || !e) { status('请填写下载开始/结束时间', true); return; }
    const intervalMs = Number($('dlInterval').value);
    status('正在下载 Exness BTCUSDm…');
    try {
      const ds = await post('/api/market/downloads', { symbol: 'BTCUSDm', intervalMs, start: new Date(s + '+08:00').toISOString(), end: new Date(e + '+08:00').toISOString() });
      status(`下载完成：${ds.quality.rows} 根 ${intervalMs === 3600000 ? 'H1' : 'M5'}`);
      await loadDatasets();
      if (intervalMs === 300000) { $('m5Select').value = ds.id; await loadSeries(); }
    } catch (err) { status('下载失败：' + err.message, true); }
  });
  $('csvFile').addEventListener('change', async ev => {
    const file = ev.target.files?.[0]; if (!file) return;
    try {
      const csv = await file.text();
      const intervalMs = Number($('dlInterval').value);
      const ds = await post('/api/market/datasets', { csv, symbol: 'BTCUSDM', provider: 'uploaded', intervalMs, sourceFile: file.name });
      status(`导入完成：${ds.quality.rows} 根`);
      await loadDatasets();
      if (intervalMs === 300000) { $('m5Select').value = ds.id; await loadSeries(); }
    } catch (err) { status('导入失败：' + err.message, true); }
    ev.target.value = '';
  });
  const canvas = $('mainChart');
  const chartArea = canvas.parentElement;
  const drag = { active: false, x: 0, start: 0, moved: false };
  let suppressClick = false;
  const plotWidth = () => Math.max(1, canvas.getBoundingClientRect().width - 94);
  function panBy(bars) {
    if (!state.rows.length) return;
    const maxStart = Math.max(0, state.rows.length - state.view.count);
    state.view.start = Math.max(0, Math.min(maxStart, state.view.start + Math.round(bars)));
    render();
  }
  window.panBy = panBy;
  canvas.addEventListener('mousedown', e => {
    if (!state.rows.length) return;
    drag.active = true; drag.x = e.clientX; drag.start = state.view.start; drag.moved = false;
    chartArea.classList.add('dragging');
  });
  window.addEventListener('mouseup', () => { if (drag.active) { drag.active = false; chartArea.classList.remove('dragging'); } });
  canvas.addEventListener('mousemove', e => {
    if (!state.rows.length) return;
    if (drag.active) {
      const delta = e.clientX - drag.x;
      if (Math.abs(delta) > 3) {
        drag.moved = true; suppressClick = true;
        const barsPerPx = state.view.count / plotWidth();
        const nextStart = Math.round(drag.start - delta * barsPerPx);
        const maxStart = Math.max(0, state.rows.length - state.view.count);
        state.view.start = Math.max(0, Math.min(maxStart, nextStart));
        render();
      }
      return;
    }
    const local = indexFromEvent(canvas, e, visibleRows().length);
    const py = e.clientY - canvas.getBoundingClientRect().top;
    if (local !== state.hoverLocal || Math.abs((state.hoverY ?? -1) - py) >= 1) { state.hoverLocal = local; state.hoverY = py; render(); }
  });
  canvas.addEventListener('mouseleave', () => { state.hoverLocal = null; state.hoverY = null; render(); });
  canvas.addEventListener('click', e => {
    if (suppressClick) { suppressClick = false; return; }
    if (!state.rows.length) return;
    const local = indexFromEvent(canvas, e, visibleRows().length);
    const row = visibleRows()[local]; if (!row) return;
    if (state.resonanceMode) { toggleMark(row.time); return; }
    setAnchor(row.time);
  });
  canvas.addEventListener('wheel', e => {
    if (!state.rows.length) return;
    e.preventDefault();
    const dir = e.deltaY > 0 ? 1 : -1;
    const next = Math.max(40, Math.min(600, state.view.count + dir * 20));
    const center = state.view.start + state.view.count / 2;
    state.view.count = next;
    const maxStart = Math.max(0, state.rows.length - next);
    state.view.start = Math.max(0, Math.min(maxStart, Math.round(center - next / 2)));
    render();
  }, { passive: false });

  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  $('saveUserBtn').addEventListener('click', () => { state.userJudgment = buildUserJudgment(); $('saveUserMsg').textContent = '已记录“我的判断”（将随提示词一起提交）'; });
  $('buildPromptBtn').addEventListener('click', buildPrompt);
  $('traecliBtn').addEventListener('click', runTraecli);
  $('importAiBtn').addEventListener('click', importAi);
  $('composeBtn').addEventListener('click', composeStrategy);
  $('runBacktestBtn').addEventListener('click', runBacktest);
  $('saveRoundBtn').addEventListener('click', saveRound);
  $('compareBtn').addEventListener('click', compareRounds);
  $('resMarkToggle').addEventListener('click', toggleResonanceMode);
  $('resClearBtn').addEventListener('click', () => { state.marks = []; state.resonance = null; $('resCommon').textContent = '尚未分析'; $('resConsensus').textContent = '—'; $('resPromptBtn').disabled = true; renderResPoints(); render(); });
  $('runResonanceBtn').addEventListener('click', runResonance);
  $('resPromptBtn').addEventListener('click', resPrompt);
  $('chartPrev').addEventListener('click', () => panBy(-Math.round(state.view.count * 0.8)));
  $('chartNext').addEventListener('click', () => panBy(Math.round(state.view.count * 0.8)));
  $('chartLatest').addEventListener('click', () => { if (state.rows.length) { state.view.start = Math.max(0, state.rows.length - state.view.count); render(); } });
  window.addEventListener('keydown', e => {
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); panBy(-Math.round(state.view.count * 0.6)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); panBy(Math.round(state.view.count * 0.6)); }
  });
  window.addEventListener('resize', () => render());
}

(async function main() {
  buildPanes();
  bind();
  await loadDatasets();
  await loadRounds().catch(() => {});
  renderResPoints();
  const m5 = $('m5Select');
  if (m5.options.length) { await loadSeries(); }
})();
