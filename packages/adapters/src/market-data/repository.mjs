import fs from 'node:fs';
import path from 'node:path';
import { parseMarketCsv } from '../files/market-csv.mjs';
import { atomicWrite, sha256 } from '../persistence/store.mjs';

function runtimeFile(runtime, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) throw new Error('行情存储路径无效');
  const root = path.resolve(runtime), file = path.resolve(root, relative);
  const within = path.relative(root, file);
  if (!within || within === '..' || within.startsWith(`..${path.sep}`) || path.isAbsolute(within)) throw new Error('行情存储路径超出运行目录');
  return file;
}

function snapshotCsvFile(runtime, meta) {
  if (!/^[a-f0-9]{64}$/.test(meta.id)) throw new Error('行情快照标识无效');
  const manifest = JSON.parse(fs.readFileSync(path.join(runtime, 'market/snapshots', meta.id, 'manifest.json'), 'utf8'));
  if (['id', 'symbol', 'provider', 'intervalMs', 'dataSha256'].some(key => manifest[key] !== meta[key])) throw new Error('行情快照清单与索引不一致');
  return runtimeFile(runtime, manifest.csvPath ?? `market/snapshots/${meta.id}/candles.csv`);
}

export function createMarketRepository(store) {
  return {
    save(csv, options) {
      const { symbol, provider, intervalMs, sourceFile } = options;
      const parsed = parseMarketCsv(csv, intervalMs);
      const dataSha256 = sha256(csv);
      const id = sha256(`${provider}:${symbol}:${intervalMs}:${dataSha256}`);
      const existing = store.get('dataset', id);
      if (existing) return existing;
      const folder = path.join(store.runtime, 'market/snapshots', id);
      const meta = {
        id, symbol: symbol.toUpperCase(), provider, intervalMs, dataSha256, sourceFile,
        quality: parsed.quality, createdAt: new Date().toISOString(), sourceMetadata: options.sourceMetadata ?? null,
      };
      atomicWrite(path.join(folder, 'candles.csv'), csv);
      atomicWrite(path.join(folder, 'manifest.json'), { ...meta, csvPath: `market/snapshots/${id}/candles.csv` });
      return store.put('dataset', id, meta);
    },
    load(id) {
      const meta = store.get('dataset', id);
      if (!meta) throw new Error('行情快照不存在');
      const csv = fs.readFileSync(snapshotCsvFile(store.runtime, meta), 'utf8');
      if (sha256(csv) !== meta.dataSha256) throw new Error('行情快照哈希校验失败');
      return { ...meta, csv, ...parseMarketCsv(csv, meta.intervalMs) };
    },
    list() { return store.list('dataset'); },
  };
}
