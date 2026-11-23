import { randomUUID } from 'node:crypto';

export function createRoundService(store) {
  function get(id) {
    const r = store.get('round', id);
    if (!r) throw new Error('轮次不存在');
    return r;
  }
  return {
    create(input = {}) {
      const id = randomUUID();
      const round = {
        id, createdAt: new Date().toISOString(),
        title: input.title || '分析轮次', tags: input.tags || [],
        market: input.market ?? {}, anchor: input.anchor ?? null, refs: input.refs ?? {},
      };
      store.put('round', id, round);
      return round;
    },
    list: () => store.list('round'),
    get,
    compare(aId, bId) {
      const a = get(aId), b = get(bId);
      const ja = a.refs.trendJudgmentId ? store.get('trendJudgment', a.refs.trendJudgmentId) : null;
      const jb = b.refs.trendJudgmentId ? store.get('trendJudgment', b.refs.trendJudgmentId) : null;
      const ca = a.refs.aiConclusionId ? store.get('aiConclusion', a.refs.aiConclusionId) : null;
      const cb = b.refs.aiConclusionId ? store.get('aiConclusion', b.refs.aiConclusionId) : null;
      const sa = a.refs.strategySpecId ? store.get('strategySpec', a.refs.strategySpecId) : null;
      const sb = b.refs.strategySpecId ? store.get('strategySpec', b.refs.strategySpecId) : null;
      const runA = a.refs.backtestRunId ? store.get('run', a.refs.backtestRunId) : null;
      const runB = b.refs.backtestRunId ? store.get('run', b.refs.backtestRunId) : null;
      const diff = {
        judgment: ja && jb ? {
          direction: [ja.direction, jb.direction], score: [ja.score, jb.score],
          checks: ja.checks.map((c, i) => ({ id: c.id, a: c.state, b: jb.checks[i]?.state ?? null })),
        } : null,
        conclusion: ca && cb ? { bias: [ca.bias, cb.bias], confidence: [ca.confidence, cb.confidence], summary: [ca.trendSummary, cb.trendSummary] } : null,
        spec: sa && sb ? { rationale: [sa.spec.rationale, sb.spec.rationale], direction: [sa.spec.direction, sb.spec.direction] } : null,
        metrics: runA && runB ? Object.fromEntries(Object.keys(runA.metrics).filter(k => typeof runA.metrics[k] === 'number').map(k => [k, [runA.metrics[k], runB.metrics[k]]])) : null,
      };
      return { a, b, diff };
    },
  };
}
