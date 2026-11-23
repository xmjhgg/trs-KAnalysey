const PAD = { left: 10, right: 64, top: 10, bottom: 18 };

function prep(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(1, Math.round(rect.width)), H = Math.max(1, Math.round(rect.height));
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return { ctx, W, H };
}
function xf(W, count) {
  const plot = W - PAD.left - PAD.right;
  const step = plot / Math.max(1, count);
  return { x: i => PAD.left + (i + 0.5) * step, step, plot };
}
function fmt(n, d = 2) { return n == null || !Number.isFinite(n) ? '—' : Number(n).toFixed(d); }

export function drawMain(canvas, visible, overlays, opts = {}) {
  const { ctx, W, H } = prep(canvas);
  const { x, step } = xf(W, visible.length);
  const { anchorTime = null, hoverIndex = null, marks = [] } = opts;
  let min = Infinity, max = -Infinity;
  for (const r of visible) { min = Math.min(min, r.low); max = Math.max(max, r.high); }
  for (const o of overlays) for (const r of visible) { const v = r[o.key]; if (v != null && Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); } }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) { min = (Number.isFinite(min) ? min : 0) - 1; max = (Number.isFinite(max) ? max : 0) + 1; }
  const top = PAD.top, bot = H - PAD.bottom, ph = bot - top;
  const y = v => top + (max - v) / (max - min) * ph;
  ctx.font = '10px ui-monospace, Consolas, monospace'; ctx.textBaseline = 'middle';
  for (let g = 0; g <= 4; g++) {
    const gy = top + ph * g / 4;
    ctx.strokeStyle = '#1b2530'; ctx.beginPath(); ctx.moveTo(PAD.left, gy); ctx.lineTo(W - PAD.right, gy); ctx.stroke();
    ctx.fillStyle = '#718090'; ctx.fillText(fmt(max - (max - min) * g / 4), W - PAD.right + 6, gy);
  }
  const bw = Math.max(1, Math.min(7, step * 0.62));
  visible.forEach((r, i) => {
    const up = r.close >= r.open; const color = up ? '#3ed598' : '#ff6b6b';
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x(i), y(r.high)); ctx.lineTo(x(i), y(r.low)); ctx.stroke();
    const t = y(Math.max(r.open, r.close)), b2 = y(Math.min(r.open, r.close));
    ctx.fillRect(x(i) - bw / 2, t, bw, Math.max(1, b2 - t));
  });
  for (const o of overlays) {
    ctx.strokeStyle = o.color; ctx.lineWidth = 1.3; ctx.setLineDash(o.dash || []);
    ctx.beginPath(); let active = false;
    visible.forEach((r, i) => { const v = r[o.key]; if (v == null || !Number.isFinite(v)) { active = false; return; } if (!active) { ctx.moveTo(x(i), y(v)); active = true; } else ctx.lineTo(x(i), y(v)); });
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (anchorTime != null) {
    const idx = visible.findIndex(r => r.time === anchorTime);
    if (idx >= 0) { ctx.strokeStyle = '#f2bd5a'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x(idx), top); ctx.lineTo(x(idx), bot); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = '#f2bd5a'; ctx.fillText('T0', x(idx) + 3, top + 8); }
  }
  if (Array.isArray(marks) && marks.length) {
    marks.forEach((mt, mi) => {
      const idx = visible.findIndex(r => r.time === mt);
      if (idx < 0) return;
      ctx.strokeStyle = '#7cc4ff'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x(idx), top); ctx.lineTo(x(idx), bot); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#7cc4ff'; ctx.beginPath(); ctx.arc(x(idx), top + 9, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#0b1218'; ctx.font = 'bold 10px ui-monospace, monospace'; ctx.textAlign = 'center';
      ctx.fillText(String(mi + 1), x(idx), top + 12); ctx.textAlign = 'left';
      ctx.font = '10px ui-monospace, Consolas, monospace';
    });
  }
  if (hoverIndex != null && hoverIndex >= 0 && hoverIndex < visible.length) {
    const r = visible[hoverIndex];
    ctx.strokeStyle = '#5b6b7a'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x(hoverIndex), top); ctx.lineTo(x(hoverIndex), bot); ctx.stroke(); ctx.setLineDash([]);
    const txt = `${new Date(r.time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}  O${fmt(r.open)} H${fmt(r.high)} L${fmt(r.low)} C${fmt(r.close)}`;
    ctx.fillStyle = '#0b1218'; ctx.strokeStyle = '#223040'; ctx.fillRect(PAD.left, top, W - PAD.right - PAD.left, 16); ctx.strokeRect(PAD.left, top, W - PAD.right - PAD.left, 16);
    ctx.fillStyle = '#cdd9e5'; ctx.fillText(txt, PAD.left + 6, top + 8);
  }
}

export function drawPane(canvas, visible, spec, opts = {}) {
  const { ctx, W, H } = prep(canvas);
  const { x, step } = xf(W, visible.length);
  const top = 6, bot = H - 6, ph = bot - top;
  const lines = spec.lines || [], bars = spec.bars || null, bands = spec.bands || [];
  let min = Infinity, max = -Infinity;
  const acc = v => { if (v != null && Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); } };
  for (const r of visible) { for (const l of lines) acc(r[l.key]); if (bars) acc(r[bars.key]); }
  for (const bd of bands) acc(bd.value);
  if (spec.range) { min = spec.range[0]; max = spec.range[1]; }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) { min = (Number.isFinite(min) ? min : 0) - 1; max = (Number.isFinite(max) ? max : 0) + 1; }
  const y = v => top + (max - v) / (max - min) * ph;
  ctx.strokeStyle = '#1b2530'; ctx.beginPath(); ctx.moveTo(PAD.left, H - 1); ctx.lineTo(W - PAD.right, H - 1); ctx.stroke();
  for (const bd of bands) { ctx.strokeStyle = bd.color || '#2a3a48'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(PAD.left, y(bd.value)); ctx.lineTo(W - PAD.right, y(bd.value)); ctx.stroke(); ctx.setLineDash([]); }
  if (spec.zero) { ctx.strokeStyle = '#2a3a48'; ctx.beginPath(); ctx.moveTo(PAD.left, y(0)); ctx.lineTo(W - PAD.right, y(0)); ctx.stroke(); }
  if (bars) {
    const bw = Math.max(1, Math.min(6, step * 0.6));
    visible.forEach((r, i) => { const v = r[bars.key]; if (v == null || !Number.isFinite(v)) return; const zero = y(0), vy = y(v); ctx.fillStyle = v >= 0 ? 'rgba(62,213,152,.7)' : 'rgba(255,107,107,.7)'; ctx.fillRect(x(i) - bw / 2, Math.min(zero, vy), bw, Math.max(1, Math.abs(zero - vy))); });
  }
  for (const l of lines) { ctx.strokeStyle = l.color; ctx.lineWidth = 1.2; ctx.beginPath(); let active = false; visible.forEach((r, i) => { const v = r[l.key]; if (v == null || !Number.isFinite(v)) { active = false; return; } if (!active) { ctx.moveTo(x(i), y(v)); active = true; } else ctx.lineTo(x(i), y(v)); }); ctx.stroke(); }
  if (opts.hoverIndex != null && opts.hoverIndex >= 0 && opts.hoverIndex < visible.length) { ctx.strokeStyle = 'rgba(91,107,122,.6)'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(x(opts.hoverIndex), top); ctx.lineTo(x(opts.hoverIndex), bot); ctx.stroke(); ctx.setLineDash([]); }
}

export function indexFromEvent(canvas, e, count) {
  const rect = canvas.getBoundingClientRect();
  const plot = rect.width - PAD.left - PAD.right;
  const step = plot / Math.max(1, count);
  const px = e.clientX - rect.left - PAD.left;
  return Math.max(0, Math.min(count - 1, Math.floor(px / step)));
}

export function drawEquity(canvas, equity) {
  const { ctx, W, H } = prep(canvas);
  const top = 14, bot = H - 16, left = 8, right = W - 56, ph = bot - top, pw = right - left;
  ctx.font = '10px ui-monospace, monospace';
  if (!equity || !equity.length) { ctx.fillStyle = '#718090'; ctx.fillText('无已平仓交易', left + 6, top + 10); return; }
  const vals = equity.map(e => e.netPnl);
  let min = Math.min(0, ...vals), max = Math.max(0, ...vals);
  if (min === max) { min -= 1; max += 1; }
  const x = i => left + (equity.length === 1 ? pw / 2 : pw * i / (equity.length - 1));
  const y = v => top + (max - v) / (max - min) * ph;
  ctx.strokeStyle = '#1b2530'; ctx.beginPath(); ctx.moveTo(left, y(0)); ctx.lineTo(right, y(0)); ctx.stroke();
  ctx.strokeStyle = '#58dec2'; ctx.lineWidth = 1.4; ctx.beginPath();
  equity.forEach((e, i) => { if (!i) ctx.moveTo(x(i), y(e.netPnl)); else ctx.lineTo(x(i), y(e.netPnl)); }); ctx.stroke();
  ctx.fillStyle = '#718090'; ctx.fillText(fmt(max), right + 6, top); ctx.fillText(fmt(min), right + 6, bot);
  ctx.fillStyle = '#58dec2'; ctx.fillText('净收益 ' + fmt(vals[vals.length - 1]), left + 4, top);
}

// 多曲线叠加（用于共振轨迹对比）。seriesList: [{ color, values:(number|null)[] }]
export function drawOverlay(canvas, seriesList, opts = {}) {
  const { ctx, W, H } = prep(canvas);
  const top = 12, bot = H - 16, left = 8, right = W - 40, ph = bot - top, pw = right - left;
  ctx.font = '10px ui-monospace, monospace'; ctx.textBaseline = 'middle';
  const n = Math.max(1, ...seriesList.map(s => s.values.length));
  let min = Infinity, max = -Infinity;
  for (const s of seriesList) for (const v of s.values) if (v != null && Number.isFinite(v)) { min = Math.min(min, v); max = Math.max(max, v); }
  if (opts.zero) { min = Math.min(min, 0); max = Math.max(max, 0); }
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) { min = (Number.isFinite(min) ? min : 0) - 1; max = (Number.isFinite(max) ? max : 0) + 1; }
  const x = i => left + (n === 1 ? pw / 2 : pw * i / (n - 1));
  const y = v => top + (max - v) / (max - min) * ph;
  if (opts.zero) { ctx.strokeStyle = '#2a3a48'; ctx.beginPath(); ctx.moveTo(left, y(0)); ctx.lineTo(right, y(0)); ctx.stroke(); }
  for (const s of seriesList) {
    ctx.strokeStyle = s.color; ctx.lineWidth = 1.2; ctx.beginPath(); let active = false;
    s.values.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { active = false; return; } if (!active) { ctx.moveTo(x(i), y(v)); active = true; } else ctx.lineTo(x(i), y(v)); });
    ctx.stroke();
  }
  ctx.fillStyle = '#718090'; ctx.fillText(fmt(max, 1), right + 4, top); ctx.fillText(fmt(min, 1), right + 4, bot);
  if (opts.label) { ctx.fillStyle = '#7d8b99'; ctx.fillText(opts.label, left + 2, top + 2); }
}
