import { withIndicators } from '@trs3/core/indicators/base.ts';
import { withTrendIndicators, DEFAULT_EMA_STOCH } from '@trs3/core/indicators/trend.ts';
import { withCciIndicators, DEFAULT_CCI_VWAP } from '@trs3/core/indicators/cci.ts';
import { computeHtfContext } from '@trs3/core/trend/htf.ts';
import { computeTrendJudgment } from '@trs3/core/trend/judgment.ts';
import { sha256 } from '@trs3/adapters/persistence/store.mjs';

function enrich(ds) {
  const rows = withIndicators(ds.candles, 14, 20, 2, 14);
  const trend = withTrendIndicators(ds.candles, DEFAULT_EMA_STOCH);
  const cci = withCciIndicators(ds.candles, DEFAULT_CCI_VWAP);
  return rows.map((r, i) => ({
    time: r.time, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume,
    rsi: r.rsi, bbMid: r.mid, bbUpper: r.upper, bbLower: r.lower,
    macd: r.macd, macdSignal: r.macdSignal, macdHist: r.macdHist, atr: r.atr,
    emaFast: trend[i].emaFast, emaSlow: trend[i].emaSlow, adx: trend[i].adx,
    plusDI: trend[i].plusDI, minusDI: trend[i].minusDI, stochK: trend[i].k, stochD: trend[i].d,
    vwap: cci[i].vwap, cci: cci[i].cci,
    percentB: r.upper != null && r.lower != null && r.upper !== r.lower ? (r.close - r.lower) / (r.upper - r.lower) : null,
  }));
}

export function createTrendService(store, market) {
  function compute({ datasetId, anchor, htfDatasetId }) {
    const ds = market.get(datasetId);
    if (ds.intervalMs !== 300000) throw new Error('趋势判断需使用 M5 数据集');
    const rows = withIndicators(ds.candles, 14, 20, 2, 14);
    let index = rows.findIndex(r => r.time === anchor);
    if (index < 0) {
      for (let i = 0; i < rows.length; i++) { if (rows[i].time <= anchor) index = i; else break; }
    }
    if (index < 0) throw new Error('anchor 早于数据集起点');
    let htf = null, htfDs = null;
    if (htfDatasetId) {
      htfDs = market.get(htfDatasetId);
      if (htfDs.intervalMs !== 3600000) throw new Error('背景数据集需为 H1');
      htf = computeHtfContext(htfDs.candles, rows[index].time, 3600000);
    }
    const judgment = computeTrendJudgment({ rows, index, htf });
    return { ds, rows, index, htf, htfDs, judgment };
  }

  return {
    series(datasetId, offset = 0, limit = 3000) {
      const ds = market.get(datasetId);
      if (ds.intervalMs !== 300000) throw new Error('图表序列需使用 M5 数据集');
      const all = enrich(ds);
      return { id: ds.id, symbol: ds.symbol, dataSha256: ds.dataSha256, total: all.length, offset, rows: all.slice(offset, offset + limit) };
    },
    judgment({ datasetId, anchor, htfDatasetId }) {
      const { ds, rows, index, htf, htfDs, judgment } = compute({ datasetId, anchor, htfDatasetId });
      const id = sha256(JSON.stringify({ datasetId, anchor: judgment.anchor, dataSha256: ds.dataSha256, htfDatasetId: htfDatasetId ?? null, ruleVersion: judgment.ruleVersion }));
      const record = {
        id, ...judgment,
        datasetId, dataSha256: ds.dataSha256, symbol: ds.symbol,
        htfDatasetId: htfDatasetId ?? null, htfDataSha256: htfDs?.dataSha256 ?? null,
        createdAt: new Date().toISOString(),
      };
      store.put('trendJudgment', id, record);
      const r = rows[index];
      return {
        ...record,
        snapshot: {
          index, time: r.time, close: r.close, rsi: r.rsi,
          emaFast: null, emaSlow: null, vwap: null, adx: htf?.adx ?? null,
          bbMid: r.mid, bbUpper: r.upper, bbLower: r.lower, atr: r.atr, macdHist: r.macdHist,
        },
      };
    },
    compute,
  };
}
