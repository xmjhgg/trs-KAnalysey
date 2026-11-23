import { randomUUID } from 'node:crypto';
import { runStrategySpec } from '@trs3/core/strategy-engine/simulate.ts';
import { summarizeTrades } from '@trs3/core/backtest/metrics.ts';
import { closedEquity } from '@trs3/core/backtest/equity.ts';
import { sha256 } from '@trs3/adapters/persistence/store.mjs';

export function createBacktestService(store, market, strategies) {
  return {
    run({ datasetId, specId, spec, htfDatasetId, start, end, quantity = 0.1, costPoints = 10 }) {
      const ds = datasetId ? market.get(datasetId) : market.getDefault();
      if (!ds) throw new Error('请先导入或下载 BTCUSDm M5 行情');
      if (ds.intervalMs !== 300000) throw new Error('回测仅支持 M5 行情');
      const strategySpec = spec ?? (specId ? strategies.get(specId).spec : null);
      if (!strategySpec) throw new Error('缺少策略规格（spec 或 specId）');
      const s = start != null ? start : ds.quality.start;
      const e = end != null ? end : ds.quality.endExclusive;
      const candles = ds.candles.filter(r => r.time >= s && r.time + ds.intervalMs <= e);
      if (candles.length < 50) throw new Error('回测区间行情过少（<50根）');
      let h1;
      if (htfDatasetId) {
        const h1ds = market.get(htfDatasetId);
        if (h1ds.intervalMs !== 3600000) throw new Error('背景数据集需为 H1');
        h1 = h1ds.candles;
      }
      const signals = runStrategySpec(candles, strategySpec, h1);
      const metrics = summarizeTrades(signals, quantity, costPoints);
      const equity = closedEquity(signals, candles, { quantity, costPoints });
      const id = randomUUID();
      const run = {
        id, status: 'completed', createdAt: new Date().toISOString(),
        config: {
          datasetId: ds.id, dataSha256: ds.dataSha256, strategySpecHash: sha256(JSON.stringify(strategySpec)),
          engineHash: strategySpec.engineHash, start: s, end: e, quantity, costPoints, htfDatasetId: htfDatasetId ?? null,
        },
        metrics, equity, signals,
      };
      store.put('run', id, run);
      return { ...run, signals: signals.slice(0, 800) };
    },
    get(id) {
      const r = store.get('run', id);
      if (!r) throw new Error('回测不存在');
      return r;
    },
    list: () => store.list('run').map(r => ({ id: r.id, status: r.status, createdAt: r.createdAt, config: r.config, metrics: r.metrics, trades: Array.isArray(r.signals) ? r.signals.length : 0 })),
  };
}
