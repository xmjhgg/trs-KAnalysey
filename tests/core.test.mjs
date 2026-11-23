import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withIndicators } from '@trs3/core/indicators/base.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '@trs3/core/indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '@trs3/core/indicators/cci.ts';
import { computeHtfContext } from '@trs3/core/trend/htf.ts';
import { computeTrendJudgment } from '@trs3/core/trend/judgment.ts';
import { composeStrategySpec } from '@trs3/core/strategy-spec/compose.ts';
import { validateStrategySpec } from '@trs3/core/strategy-spec/validate.ts';
import { runStrategySpec } from '@trs3/core/strategy-engine/simulate.ts';
import { computeResonance } from '@trs3/core/resonance/analyze.ts';
import { summarizeTrades } from '@trs3/core/backtest/metrics.ts';
import { closedEquity } from '@trs3/core/backtest/equity.ts';

const M5 = 300000, H1 = 3600000;
function gen(n, start, step, base = 30000) {
  let s = 42, price = base; const rows = [];
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  for (let i = 0; i < n; i++) {
    const open = price; const close = Math.max(1000, open + (rnd() - 0.48) * 20);
    rows.push({ time: start + i * step, open, high: Math.max(open, close) + rnd() * 5, low: Math.min(open, close) - rnd() * 5, close, volume: 100 + Math.round(rnd() * 80) });
    price = close;
  }
  return rows;
}
const hourBase = Math.floor(Date.now() / H1) * H1;
const h1 = gen(120, hourBase - 120 * H1, H1);
const m5 = gen(1200, hourBase - 100 * H1, M5);

test('指标计算：长度一致且关键指标可用', () => {
  const rows = withIndicators(m5, 14, 20, 2, 14);
  assert.equal(rows.length, m5.length);
  const last = rows[rows.length - 1];
  assert.ok(Number.isFinite(last.rsi));
  assert.ok(Number.isFinite(last.mid) && Number.isFinite(last.upper) && Number.isFinite(last.lower));
  assert.ok(Number.isFinite(last.atr));
  const trend = withTrendIndicators(m5, DEFAULT_EMA_STOCH);
  assert.ok(Number.isFinite(trend[trend.length - 1].emaFast));
  const cci = withCciIndicators(m5, DEFAULT_CCI_VWAP);
  assert.ok(Number.isFinite(cci[cci.length - 1].vwap) || cci[cci.length - 1].vwap == null);
});

test('H1 背景上下文可计算', () => {
  const anchor = m5[m5.length - 1].time;
  const htf = computeHtfContext(h1, anchor, H1);
  assert.ok(htf && ['trend_up', 'trend_down', 'range', 'unknown'].includes(htf.regime));
});

test('趋势判断：返回 checks/score/direction', () => {
  const rows = withIndicators(m5, 14, 20, 2, 14);
  const idx = rows.length - 30;
  const htf = computeHtfContext(h1, rows[idx].time, H1);
  const j = computeTrendJudgment({ rows, index: idx, htf });
  assert.ok(['long', 'short', 'neutral'].includes(j.direction));
  assert.ok(typeof j.score === 'number' && j.score >= 0 && j.score <= 100);
  assert.equal(j.checks.length, 9);
  assert.ok(j.keyLevels.length > 0);
});

test('策略规格：组装后通过校验', () => {
  const rows = withIndicators(m5, 14, 20, 2, 14);
  const idx = rows.length - 30;
  const j = computeTrendJudgment({ rows, index: idx });
  const spec = composeStrategySpec(j, { stopAtr: 2, riskReward: 2, quantity: 0.1 });
  const v = validateStrategySpec(spec);
  assert.equal(v.valid, true, v.errors.join(';'));
  assert.ok(spec.entry.conditions.length >= 2);
});

test('通用引擎：回测产出信号并可统计', () => {
  const rows = withIndicators(m5, 14, 20, 2, 14);
  const idx = rows.length - 30;
  const j = computeTrendJudgment({ rows, index: idx });
  const spec = composeStrategySpec(j, { stopAtr: 2, riskReward: 2, quantity: 0.1 });
  const signals = runStrategySpec(m5, spec, h1);
  assert.ok(Array.isArray(signals));
  const metrics = summarizeTrades(signals, 0.1, 10);
  assert.equal(typeof metrics.netPnl, 'number');
  assert.ok(Number.isFinite(metrics.closed));
  const eq = closedEquity(signals, m5, { quantity: 0.1, costPoints: 10 });
  assert.ok(Array.isArray(eq));
  for (const sig of signals) {
    assert.ok(['long', 'short'].includes(sig.direction));
    assert.ok(Number.isFinite(sig.entry) && Number.isFinite(sig.stop));
  }
});

test('多点共振：返回共性统计与对齐轨迹', () => {
  const rows = withIndicators(m5, 14, 20, 2, 14);
  const marks = [200, 400, 600, 800].map(i => rows[i].time);
  const res = computeResonance({ rows, marks, before: 30, after: 30 });
  assert.equal(res.points.length, 4);
  assert.ok(res.commonalities.length > 0);
  for (const cm of res.commonalities) {
    assert.ok(cm.ratio >= 0 && cm.ratio <= 1);
    assert.ok(cm.support <= cm.total);
    assert.equal(cm.total, 4);
  }
  assert.ok(['long', 'short', 'neutral'].includes(res.consensus.direction));
  assert.ok(res.consensus.confluence >= 0 && res.consensus.confluence <= 100);
  for (const p of res.points) {
    assert.equal(p.aligned.length, 61); // -30..30
    assert.ok(p.aligned.some(a => a.offset === 0 && a.ret === 0));
  }
});
