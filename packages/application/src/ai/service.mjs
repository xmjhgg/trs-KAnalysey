import { sha256 } from '@trs3/adapters/persistence/store.mjs';
import { renderPromptMarkdown, parseAiResult, validateAiConclusion } from '@trs3/adapters/ai/prompt-io.mjs';
import { runTraecli } from '@trs3/adapters/ai/traecli-bridge.mjs';

const PROMPT_VERSION = 'ai-prompt-v1';

const OUTPUT_SCHEMA = {
  type: 'object',
  required: ['bias', 'confidence', 'trendSummary', 'keyLevels', 'supports', 'risks', 'invalidation'],
  properties: {
    bias: { enum: ['bullish', 'bearish', 'neutral'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    trendSummary: { type: 'string' },
    keyLevels: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, price: { type: 'number' } } } },
    supports: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } },
    invalidation: { type: 'string' },
    strategyHints: { type: 'object', properties: { templateIdea: { type: 'string' }, entryIdeas: { type: 'array', items: { type: 'string' } }, exitIdeas: { type: 'array', items: { type: 'string' } }, filters: { type: 'array', items: { type: 'string' } } } },
  },
};

export function createAiService(store, market, trend) {
  function getPrompt(id) {
    const p = store.get('aiPrompt', id);
    if (!p) throw new Error('提示词不存在');
    return p;
  }

  function saveConclusion(prompt, obj, backend) {
    const outputHash = sha256(JSON.stringify(obj));
    const id = sha256(prompt.id + backend + outputHash);
    const conclusion = {
      id, promptId: prompt.id, promptVersion: prompt.promptVersion, promptHash: prompt.promptHash,
      inputHash: prompt.inputHash, outputHash, anchor: prompt.anchor, datasetId: prompt.datasetId, dataSha256: prompt.dataSha256,
      backend, bias: obj.bias, confidence: obj.confidence, trendSummary: obj.trendSummary,
      keyLevels: obj.keyLevels, supports: obj.supports, risks: obj.risks, invalidation: obj.invalidation,
      strategyHints: obj.strategyHints ?? null, degraded: false, version: 1, createdAt: new Date().toISOString(),
    };
    store.put('aiConclusion', id, conclusion);
    return conclusion;
  }

  return {
    buildPrompt({ datasetId, anchor, htfDatasetId, userJudgment }) {
      if (!datasetId) throw new Error('缺少 datasetId');
      const { ds, rows, index, htf, judgment } = trend.compute({ datasetId, anchor, htfDatasetId });
      const recent = rows.slice(Math.max(0, index - 19), index + 1).map(r => ({
        time: r.time, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume,
        rsi: r.rsi, macdHist: r.macdHist, atr: r.atr,
      }));
      const marketMeta = {
        symbol: ds.symbol, provider: ds.provider, intervalMs: ds.intervalMs, dataSha256: ds.dataSha256,
        coverage: { start: ds.quality.start, endExclusive: ds.quality.endExclusive },
        htf: htf ? { intervalMs: htf.intervalMs, regime: htf.regime, adx: htf.adx, rsi: htf.rsi, vwap: htf.vwap } : null,
      };
      const prompt = { promptVersion: PROMPT_VERSION, market: marketMeta, judgment, userJudgment: userJudgment ?? null, recentCandles: recent, outputSchema: OUTPUT_SCHEMA };
      const markdown = renderPromptMarkdown(prompt);
      const inputHash = sha256(JSON.stringify({ datasetId, anchor: judgment.anchor, dataSha256: ds.dataSha256, htfDatasetId: htfDatasetId ?? null, userJudgment: userJudgment ?? null, promptVersion: PROMPT_VERSION }));
      const promptHash = sha256(markdown);
      const id = sha256(inputHash + promptHash);
      const record = {
        id, promptVersion: PROMPT_VERSION, promptHash, inputHash,
        datasetId, dataSha256: ds.dataSha256, anchor: judgment.anchor, htfDatasetId: htfDatasetId ?? null,
        prompt, markdown, createdAt: new Date().toISOString(),
      };
      store.put('aiPrompt', id, record);
      return { promptId: id, promptVersion: PROMPT_VERSION, promptHash, inputHash, markdown, judgment, market: marketMeta };
    },
    getPrompt,
    importResult({ promptId, text }) {
      const prompt = getPrompt(promptId);
      const obj = parseAiResult(text);
      const v = validateAiConclusion(obj);
      if (!v.valid) throw new Error('AI 结果校验失败：' + v.errors.join('；'));
      return saveConclusion(prompt, obj, 'manual');
    },
    async runTraecli({ promptId }) {
      const prompt = getPrompt(promptId);
      const r = await runTraecli(prompt.markdown);
      if (!r.ok) throw new Error(r.error);
      const obj = parseAiResult(r.output);
      const v = validateAiConclusion(obj);
      if (!v.valid) throw new Error('traecli 结果校验失败：' + v.errors.join('；'));
      return saveConclusion(prompt, obj, 'traecli');
    },
    getConclusion(id) {
      const c = store.get('aiConclusion', id);
      if (!c) throw new Error('结论不存在');
      return c;
    },
    listConclusions: () => store.list('aiConclusion'),
  };
}
