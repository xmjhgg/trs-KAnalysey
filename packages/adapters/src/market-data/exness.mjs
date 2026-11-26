import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { validateCandles } from '@trs3/core/market/validation.ts';
import { writeCsv } from '../files/csv.mjs';

const ARCHIVE = 'https://ticks.ex2archive.com/ticks/';
const DAY = 86400000;
const INTERVALS = new Set([300000, 3600000]);
const SYMBOLS = new Map([['BTCUSDM', 'BTCUSDm']]);
const CSV_HEADER = '"Exness","Symbol","Timestamp","Bid","Ask"';
const iso = time => new Date(time).toISOString();

async function request(url, fetcher, timeout = 30000) {
  const response = await fetcher(new URL(url), { signal: AbortSignal.timeout(timeout) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Exness 行情接口 HTTP ${response.status} (${url})`);
  return response;
}

async function list(path, fetcher) {
  const response = await request(ARCHIVE + path, fetcher);
  if (!response) return null;
  const entries = await response.json();
  if (!Array.isArray(entries) || entries.some(entry => !entry || typeof entry.name !== 'string' || !['file', 'directory'].includes(entry.type))) {
    throw new Error(`Exness 行情目录格式无效 (${path})`);
  }
  return entries;
}

function partition(symbol, path, periodStart, periodEnd, entries) {
  const name = `Exness_${symbol}_${path.split('/').slice(1, -1).join('_')}.zip`;
  const file = entries?.find(entry => entry.name === name && entry.type === 'file');
  return { url: ARCHIVE + path + name, name, start: periodStart, end: periodEnd, listed: Boolean(file), modifiedAt: file?.mtime ?? null };
}

async function findPartitions(symbol, begin, stop, fetcher) {
  const selected = new Map();
  const yearListings = new Map();
  const first = new Date(begin);
  for (let monthStart = Date.UTC(first.getUTCFullYear(), first.getUTCMonth()); monthStart < stop;) {
    const date = new Date(monthStart);
    const year = date.getUTCFullYear();
    const monthEnd = Date.UTC(year, date.getUTCMonth() + 1);
    const monthPath = `${symbol}/${iso(monthStart).slice(0, 7).replace('-', '/')}/`;
    const entries = await list(monthPath, fetcher);
    const month = partition(symbol, monthPath, monthStart, monthEnd, entries);
    if (entries?.some(entry => entry.type === 'directory' && /^\d{2}$/.test(entry.name))) {
      for (let day = Math.max(monthStart, Math.floor(begin / DAY) * DAY); day < Math.min(monthEnd, stop); day += DAY) {
        const dayName = iso(day).slice(8, 10);
        const dayPath = `${monthPath}${dayName}/`;
        const present = entries.some(entry => entry.type === 'directory' && entry.name === dayName);
        const dayEntries = present ? await list(dayPath, fetcher) : null;
        const daily = partition(symbol, dayPath, day, day + DAY, dayEntries);
        selected.set(daily.url, daily);
      }
    } else if (!month.listed && !entries) {
      const yearPath = `${symbol}/${year}/`;
      if (!yearListings.has(year)) yearListings.set(year, await list(yearPath, fetcher));
      const yearEntries = yearListings.get(year);
      const annual = partition(symbol, yearPath, Date.UTC(year, 0), Date.UTC(year + 1, 0), yearEntries);
      const archive = annual.listed && !yearEntries.some(entry => entry.type === 'directory') ? annual : month;
      selected.set(archive.url, archive);
    } else {
      selected.set(month.url, month);
    }
    monthStart = monthEnd;
  }
  return [...selected.values()];
}

async function readTicks(filePath, archive, symbol, onTick) {
  const zip = await yauzl.openPromise(filePath, { strictFileNames: true });
  try {
    if (zip.entryCount !== 1) throw new Error('ZIP 应仅包含一份 tick CSV');
    let firstTick = null;
    let lastTick = null;
    let ticks = 0;
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== archive.name.replace(/\.zip$/, '.csv')) throw new Error('ZIP 内 tick CSV 文件名无效');
      const stream = await zip.openReadStreamPromise(entry);
      let crc = 0;
      let remainder = '';
      let headerRead = false;
      const readLine = line => {
        line = line.replace(/\r$/, '');
        if (!headerRead) {
          if (line.replace(/^\uFEFF/, '') !== CSV_HEADER) throw new Error('tick CSV 表头无效');
          headerRead = true;
          return;
        }
        const fields = /^"exness","([^"]+)","(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}\.\d{3}Z)",(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(line);
        const time = fields ? Date.parse(`${fields[2]}T${fields[3]}`) : NaN;
        const bid = Number(fields?.[4]);
        const ask = Number(fields?.[5]);
        if (fields?.[1] !== symbol || !Number.isFinite(time) || time < archive.start || time >= archive.end ||
          (lastTick !== null && time < lastTick) || !(bid > 0 && Number.isFinite(ask) && ask >= bid)) {
          throw new Error(`tick CSV 第 ${ticks + 2} 行品种、时间或报价无效`);
        }
        firstTick ??= time;
        lastTick = time;
        ticks++;
        onTick(time, bid);
      };
      for await (const chunk of stream) {
        crc = crc32(chunk, crc);
        const lines = (remainder + chunk.toString('utf8')).split('\n');
        remainder = lines.pop();
        for (const line of lines) readLine(line);
        if (remainder.length > 1024) throw new Error('tick CSV 行长度无效');
      }
      if (remainder) readLine(remainder);
      if (!headerRead) throw new Error('tick CSV 为空');
      if (crc !== entry.crc32) throw new Error('tick CSV 校验失败');
    }
    return { firstTick, lastTick, ticks };
  } finally {
    zip.close();
  }
}

// 该站点对 undici 的大文件流式读取会卡死；Windows 下改用 curl.exe 下载。
async function downloadZip(url, filePath, fetcher, timeout = 1200000) {
  if (process.platform === 'win32') {
    await new Promise((resolve, reject) => {
      const p = spawn('curl.exe', ['-sS', '-L', '--retry', '6', '--retry-delay', '2', '--retry-all-errors', '--max-time', String(Math.round(timeout / 1000)), '-o', filePath, url], { windowsHide: true });
      let err = '';
      p.stderr.on('data', d => { err += d; });
      p.on('error', e => reject(new Error('curl 启动失败：' + e.message)));
      p.on('close', code => code === 0 ? resolve() : reject(new Error('curl 退出码 ' + code + '：' + err.slice(0, 300))));
    });
    return;
  }
  const response = await request(url, fetcher, timeout);
  if (!response) throw new Error('下载为空');
  if (!response.body) throw new Error('下载内容为空');
  const hash = createHash('sha256');
  const measure = new Transform({ transform(chunk, _, callback) { hash.update(chunk); callback(null, chunk); } });
  await pipeline(response.body, measure, createWriteStream(filePath));
}

async function readPartition(archive, symbol, fetcher, onTick) {
  if (!archive.listed) return null;
  const folder = await mkdtemp(join(tmpdir(), 'trs-exness-'));
  const filePath = join(folder, archive.name);
  try {
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await downloadZip(archive.url, filePath, fetcher, 1200000); lastErr = null; break; }
      catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 2000 * attempt)); }
    }
    if (lastErr) throw lastErr;
    const buf = fs.readFileSync(filePath);
    const sha = createHash('sha256').update(buf).digest('hex');
    return { ...await readTicks(filePath, archive, symbol, onTick), bytes: buf.length, sha256: sha };
  } catch (error) {
    throw new Error(`Exness 行情 ZIP 无法读取 (${archive.url})：${error.message}`, { cause: error });
  } finally {
    await unlink(filePath).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(folder);
  }
}

function candleGaps(rows, begin, stop, step) {
  const gaps = [];
  let next = begin;
  for (const row of rows) {
    if (row.time > next) gaps.push({ start: iso(next), endExclusive: iso(row.time), candles: (row.time - next) / step });
    next = row.time + step;
  }
  if (next < stop) gaps.push({ start: iso(next), endExclusive: iso(stop), candles: (stop - next) / step });
  return gaps;
}

export async function fetchExness({ symbol, start, end, intervalMs = 300000 }, fetcher = fetch) {
  const instrument = SYMBOLS.get(String(symbol).trim().toUpperCase());
  const begin = Date.parse(start);
  const stop = Date.parse(end);
  const now = Date.now();
  const timezone = /(?:Z|[+-]\d{2}:\d{2})$/i;
  if (!instrument) throw new Error('本系统仅支持 Exness BTCUSDm');
  if (!INTERVALS.has(intervalMs) || !timezone.test(start) || !timezone.test(end) ||
    !Number.isFinite(begin) || !Number.isFinite(stop) || begin % intervalMs || stop % intervalMs ||
    begin >= stop || stop > Math.floor(now / intervalMs) * intervalMs || stop - begin > 180 * DAY) {
    throw new Error('请输入带时区且对齐周期的已收盘区间，支持 M5/H1，单次最多180天');
  }
  const rows = [];
  const partitions = [];
  for (const archive of await findPartitions(instrument, begin, stop, fetcher)) {
    const bars = new Map();
    const result = await readPartition(archive, instrument, fetcher, (time, bid) => {
      if (time < begin || time >= stop) return;
      const opening = Math.floor(time / intervalMs) * intervalMs;
      const candle = bars.get(opening);
      if (!candle) bars.set(opening, { time: opening, open: bid, high: bid, low: bid, close: bid, volume: 1 });
      else { candle.high = Math.max(candle.high, bid); candle.low = Math.min(candle.low, bid); candle.close = bid; candle.volume++; }
    });
    const published = Date.parse(archive.modifiedAt);
    const mutable = archive.end > now || (Number.isFinite(published) && published < archive.end);
    const closedUntil = result?.lastTick != null && mutable ? Math.floor(result.lastTick / intervalMs) * intervalMs : archive.end;
    for (const candle of bars.values()) if (candle.time + intervalMs <= closedUntil) rows.push(candle);
    partitions.push({
      url: archive.url, start: iso(archive.start), endExclusive: iso(archive.end),
      status: result ? (result.ticks ? 'downloaded' : 'empty') : 'unavailable',
      modifiedAt: archive.modifiedAt, ticks: result?.ticks ?? 0,
      firstTick: result?.firstTick == null ? null : iso(result.firstTick),
      lastTick: result?.lastTick == null ? null : iso(result.lastTick),
      closedUntil: result?.lastTick == null ? null : iso(closedUntil),
      bytes: result?.bytes ?? null, sha256: result?.sha256 ?? null,
    });
  }
  if (!rows.length) throw new Error(`Exness 未返回 ${instrument} 在所选区间内的已收盘K线，请检查交易时段和档案发布时间`);
  const quality = validateCandles(rows, intervalMs);
  return {
    csv: writeCsv(rows.map(({ time, ...prices }) => ({ timestamp_ms: time, ...prices }))),
    sourceMetadata: {
      source: 'Exness public tick history', provider: 'exness', symbol: instrument,
      priceType: 'bid', volumeType: 'tick-count', intervalMs,
      requestedStart: start, requestedEnd: end,
      coverageStart: iso(quality.start), coverageEndExclusive: iso(quality.endExclusive),
      partitions, gaps: candleGaps(rows, begin, stop, intervalMs), quality,
    },
  };
}
