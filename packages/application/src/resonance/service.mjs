import { withIndicators } from '@trs3/core/indicators/base.ts';
import { computeHtfContext } from '@trs3/core/trend/htf.ts';
import { computeResonance } from '@trs3/core/resonance/analyze.ts';
import { sha256 } from '@trs3/adapters/persistence/store.mjs';
import { renderResonanceMarkdown } from '@trs3/adapters/ai/prompt-io.mjs';

const PROMPT_VERSION = 'resonance-prompt-v1';
const OUTPUT_SCHEMA = {
  type: 'object',
  required: ['bias', 'confidence', 'trendSummary', 'keyLevels', 'supports', 'risks', 'invalidation'],
  properties: {
    bias: { enum: ['bullish', 'bearish', 'neutral'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    trendSummary: { type: 'string' },
    keyLevels: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, price: { type: 'number' } } } },
    supports: { type: 'array', items: { type: 'string' }, description: '成立的共性（引用统计中的特征与比例）' },
    risks: { type: 'array', items: { type: 'string' }, description: '点位间的不一致/分歧' },
    invalidation: { type: 'string' },
  },
};

export function createResonanceService(store, market) {
  function compute({ datasetId, marks, htfDatasetId, before, after }) {
    if (!datasetId) throw new Error('缺少 datasetId');
    if (!Array.isArray(marks) || marks.length < 2) throw new Error('请至少选择 2 个 K 线点位');
    const ds = market.get(datasetId);
    if (ds.intervalMs !== 300000) throw new Error('共振分析需使用 M5 数据集');
    const rows = withIndicators(ds.candles, 14, 20, 2, 14);
    const htfByMark = new Map();
    let htfDs = null;
    if (htfDatasetId) {
      htfDs = market.get(htfDatasetId);
      if (htfDs.intervalMs !== 3600000) throw new Error('背景数据集需为 H1');
      for (const m of marks) htfByMark.set(m, computeHtfContext(htfDs.candles, m, 3600000));
    }
    const result = computeResonance({ rows, marks, before, after, htfByMark });
    if (!result.points.length) throw new Error('所选点位不在行情范围内');
    return { ds, htfDs, result };
  }

  return {
    analyze(input) {
      const { ds, htfDs, result } = compute(input);
      const id = sha256(JSON.stringify({ datasetId: ds.id, marks: input.marks, before: result.before, after: result.after, dataSha256: ds.dataSha256 }));
      const record = {
        id, datasetId: ds.id, dataSha256: ds.dataSha256, symbol: ds.symbol,
        htfDatasetId: input.htfDatasetId ?? null, htfDataSha256: htfDs?.dataSha256 ?? null,
        before: result.before, after: result.after, createdAt: new Date().toISOString(),
        points: result.points, commonalities: result.commonalities, consensus: result.consensus, engineHash: result.engineHash,
      };
      store.put('resonance', id, record);
      return record;
    },
    buildPrompt(input) {
      const { ds, htfDs, result } = compute(input);
      const compactPoints = result.points.map(p => ({ time: p.time, direction: p.direction, regime: p.regime, score: p.score, features: p.features, numeric: p.numeric, hints: p.hints }));
      const marketMeta = {
        symbol: ds.symbol, provider: ds.provider, intervalMs: ds.intervalMs, dataSha256: ds.dataSha256,
        coverage: { start: ds.quality.start, endExclusive: ds.quality.endExclusive },
        htf: htfDs ? { intervalMs: 3600000, dataSha256: htfDs.dataSha256 } : null,
        window: { before: result.before, after: result.after }, points: result.points.length,
      };
      const prompt = {
        promptVersion: PROMPT_VERSION, market: marketMeta, points: compactPoints,
        commonalities: result.commonalities, consensus: result.consensus,
        userNote: input.userNote ?? '', outputSchema: OUTPUT_SCHEMA,
      };
      const markdown = renderResonanceMarkdown(prompt);
      const inputHash = sha256(JSON.stringify({ datasetId: ds.id, marks: input.marks, before: result.before, after: result.after, dataSha256: ds.dataSha256, htfDatasetId: input.htfDatasetId ?? null, userNote: input.userNote ?? '', promptVersion: PROMPT_VERSION }));
      const promptHash = sha256(markdown);
      const id = sha256(inputHash + promptHash);
      const record = {
        id, promptVersion: PROMPT_VERSION, promptHash, inputHash, kind: 'resonance',
        datasetId: ds.id, dataSha256: ds.dataSha256, anchor: null, htfDatasetId: input.htfDatasetId ?? null,
        prompt, markdown, createdAt: new Date().toISOString(),
      };
      store.put('aiPrompt', id, record);
      return { promptId: id, promptVersion: PROMPT_VERSION, promptHash, inputHash, markdown, resonance: result };
    },
  };
}
