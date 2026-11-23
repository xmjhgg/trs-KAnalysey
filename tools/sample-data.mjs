// 生成合成 BTCUSDm 行情（M5 + H1）用于离线演示与冒烟测试。
// 输出：runtime/seed/m5.csv、runtime/seed/h1.csv（可用页面“导入 CSV”或脚本导入）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seedDir = path.join(root, 'runtime/seed');
fs.mkdirSync(seedDir, { recursive: true });

let s = 123456789;
const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

const HOUR = 3600000, M5 = 300000;
const hourBase = Math.floor(Date.now() / HOUR) * HOUR;
const start = hourBase - 250 * HOUR; // 250 小时 = 3000 根 M5
const n = 3000;

function drift(i) {
  // 造出趋势段 + 震荡段的行情，便于验证判断/策略
  const phase = Math.floor(i / 400) % 3;
  if (phase === 0) return 0.06;
  if (phase === 1) return -0.05;
  return 0.0;
}

let price = 30000;
const m5 = [];
for (let i = 0; i < n; i++) {
  const open = price;
  const change = drift(i) + (rnd() - 0.5) * 22;
  const close = Math.max(1000, open + change);
  const high = Math.max(open, close) + rnd() * 6;
  const low = Math.min(open, close) - rnd() * 6;
  const volume = Math.round(50 + rnd() * 150);
  m5.push({ time: start + i * M5, open: +open.toFixed(2), high: +high.toFixed(2), low: +low.toFixed(2), close: +close.toFixed(2), volume });
  price = close;
}

const hours = Math.floor(n / 12);
const h1 = [];
for (let k = 0; k < hours; k++) {
  const chunk = m5.slice(k * 12, k * 12 + 12);
  if (chunk.length < 12) break;
  h1.push({
    time: chunk[0].time,
    open: chunk[0].open,
    high: Math.max(...chunk.map(c => c.high)),
    low: Math.min(...chunk.map(c => c.low)),
    close: chunk[chunk.length - 1].close,
    volume: chunk.reduce((a, c) => a + c.volume, 0),
  });
}

const toCsv = rows => ['timestamp_ms,open,high,low,close,volume', ...rows.map(r => `${r.time},${r.open},${r.high},${r.low},${r.close},${r.volume}`)].join('\n') + '\n';
fs.writeFileSync(path.join(seedDir, 'm5.csv'), toCsv(m5));
fs.writeFileSync(path.join(seedDir, 'h1.csv'), toCsv(h1));
console.log(`已生成 ${path.join(seedDir, 'm5.csv')} (${m5.length} 根) 与 h1.csv (${h1.length} 根)`);
console.log(`覆盖：${new Date(start).toISOString()} ~ ${new Date(hourBase).toISOString()}`);
