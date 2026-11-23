import { fetchExness } from '@trs3/adapters/market-data/exness.mjs';

function settings(options = {}) {
  const value = { symbol: 'BTCUSDM', provider: 'uploaded', intervalMs: 300000, sourceFile: 'upload.csv', ...options };
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(value.symbol) || !/^[A-Za-z0-9._-]{1,40}$/.test(value.provider) || ![300000, 3600000].includes(value.intervalMs)) {
    throw new Error('品种、来源或周期无效（周期仅支持 M5/H1）');
  }
  return value;
}

export function createMarketService(store, repository) {
  return {
    list: () => repository.list(),
    get: id => repository.load(id),
    getDefault() {
      const all = repository.list().filter(d => d.symbol === 'BTCUSDM' && d.intervalMs === 300000)
        .sort((a, b) => b.quality.endExclusive - a.quality.endExclusive);
      return all[0] ? repository.load(all[0].id) : null;
    },
    importCsv(csv, options = {}) {
      return repository.save(csv, settings(options));
    },
    async download({ symbol = 'BTCUSDm', intervalMs = 300000, start, end }) {
      if (!start || !end) throw new Error('请提供带时区的 start/end');
      const { csv, sourceMetadata } = await fetchExness({ symbol, start, end, intervalMs });
      return repository.save(csv, { symbol: 'BTCUSDM', provider: 'exness', intervalMs, sourceFile: `exness-${symbol}-${intervalMs}.csv`, sourceMetadata });
    },
    candles(id, offset = 0, limit = 10000) {
      const d = repository.load(id);
      return { id: d.id, symbol: d.symbol, intervalMs: d.intervalMs, dataSha256: d.dataSha256, total: d.candles.length, offset, candles: d.candles.slice(offset, offset + limit) };
    },
  };
}
