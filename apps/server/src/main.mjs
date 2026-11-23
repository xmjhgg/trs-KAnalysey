import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { services, root } from './bootstrap/services.mjs';

const WEB_ROOT = path.join(root, 'apps/web/public');

async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > 32 * 1024 * 1024) throw new Error('请求体超过32MB'); chunks.push(c); }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new Error('请求体不是合法 JSON'); }
}

function send(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const file = path.resolve(WEB_ROOT, '.' + rel);
  if (!file.startsWith(WEB_ROOT)) { send(res, { error: '路径无效' }, 403); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const index = path.join(WEB_ROOT, 'index.html');
    if (fs.existsSync(index)) { res.writeHead(200, { 'content-type': MIME['.html'] }); res.end(fs.readFileSync(index)); return; }
    send(res, { error: '页面不存在' }, 404); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(file));
}

export function createServer(app = services()) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const method = req.method;
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) { send(res, { error: '仅接受本机访问' }, 403); return; }
      if (parts[0] !== 'api') { if (method === 'GET') { serveStatic(res, url.pathname); return; } send(res, { error: '接口不存在' }, 404); return; }

      const q = url.searchParams;
      const [, a, b, c, d] = parts;
      const body = ['POST', 'PUT'].includes(method) ? await readBody(req) : {};

      if (a === 'health') return send(res, { ok: true, engineHashes: { strategy: 'strategy-engine-v1', trend: 'trend-engine-v1' } });

      if (a === 'market') {
        if (b === 'collections' && method === 'GET') return send(res, app.market.list());
        if (b === 'default' && method === 'GET') { const ds = app.market.getDefault(); return send(res, ds ? { id: ds.id, dataSha256: ds.dataSha256, quality: ds.quality } : null); }
        if (b === 'datasets' && method === 'POST') return send(res, app.market.importCsv(body.csv, { symbol: body.symbol, provider: body.provider, intervalMs: Number(body.intervalMs) || 300000, sourceFile: body.sourceFile || 'upload.csv' }), 201);
        if (b === 'downloads' && method === 'POST') return send(res, await app.market.download({ symbol: body.symbol, intervalMs: Number(body.intervalMs) || 300000, start: body.start, end: body.end }), 201);
        if (b === 'datasets' && c && d === 'candles' && method === 'GET') {
          const offset = Number(q.get('offset') ?? 0), limit = Number(q.get('limit') ?? 10000);
          return send(res, app.market.candles(c, offset, limit));
        }
        if (b === 'datasets' && c && method === 'GET') { const ds = app.market.get(c); return send(res, { id: ds.id, symbol: ds.symbol, provider: ds.provider, intervalMs: ds.intervalMs, dataSha256: ds.dataSha256, quality: ds.quality }); }
        return send(res, { error: '行情接口不存在' }, 404);
      }

      if (a === 'trend') {
        if (b === 'series' && method === 'GET') return send(res, app.trend.series(q.get('datasetId'), Number(q.get('offset') ?? 0), Number(q.get('limit') ?? 3000)));
        if (b === 'judgment' && method === 'GET') return send(res, app.trend.judgment({ datasetId: q.get('datasetId'), anchor: Number(q.get('anchor')), htfDatasetId: q.get('htfDatasetId') || null }));
        return send(res, { error: '趋势接口不存在' }, 404);
      }

      if (a === 'ai') {
        if (b === 'prompts' && method === 'POST') return send(res, app.ai.buildPrompt(body), 201);
        if (b === 'prompts' && c && d === 'download' && method === 'GET') {
          const p = app.ai.getPrompt(c);
          res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="prompt-${c}.md"` });
          return res.end(p.markdown);
        }
        if (b === 'prompts' && c && method === 'GET') return send(res, app.ai.getPrompt(c));
        if (b === 'import' && method === 'POST') return send(res, app.ai.importResult(body), 201);
        if (b === 'traecli' && method === 'POST') return send(res, await app.ai.runTraecli(body), 201);
        if (b === 'conclusions' && method === 'GET' && !c) return send(res, app.ai.listConclusions());
        if (b === 'conclusions' && c && method === 'GET') return send(res, app.ai.getConclusion(c));
        return send(res, { error: 'AI 接口不存在' }, 404);
      }

      if (a === 'strategies') {
        if (b === 'compose' && method === 'POST') {
          let judgment = body.judgment;
          if (!judgment && body.judgmentId) judgment = app.store.get('trendJudgment', body.judgmentId);
          if (!judgment) throw new Error('缺少 judgment 或 judgmentId');
          return send(res, app.strategies.compose({ judgment, options: body.options ?? {} }), 201);
        }
        if (b === 'specs' && method === 'POST') return send(res, app.strategies.save(body), 201);
        if (b === 'specs' && method === 'GET' && !c) return send(res, app.strategies.list());
        if (b === 'specs' && c && method === 'GET') return send(res, app.strategies.get(c));
        return send(res, { error: '策略接口不存在' }, 404);
      }

      if (a === 'backtests') {
        if (method === 'POST' && !b) return send(res, app.backtests.run(body), 201);
        if (method === 'GET' && !b) return send(res, app.backtests.list());
        if (method === 'GET' && b === 'files' && c) { const run = app.backtests.get(c); return send(res, { trades: run.signals, equity: run.equity, metrics: run.metrics }); }
        if (method === 'GET' && b) return send(res, app.backtests.get(b));
        return send(res, { error: '回测接口不存在' }, 404);
      }

      if (a === 'rounds') {
        if (b === 'compare' && method === 'GET') return send(res, app.rounds.compare(q.get('a'), q.get('b')));
        if (method === 'POST' && !b) return send(res, app.rounds.create(body), 201);
        if (method === 'GET' && !b) return send(res, app.rounds.list());
        if (method === 'GET' && b) return send(res, app.rounds.get(b));
        return send(res, { error: '轮次接口不存在' }, 404);
      }

      if (a === 'resonance') {
        if (b === 'analyze' && method === 'POST') return send(res, app.resonance.analyze(body), 201);
        if (b === 'prompt' && method === 'POST') return send(res, app.resonance.buildPrompt(body), 201);
        if (b === 'list' && method === 'GET') return send(res, app.store.list('resonance'));
        if (b && method === 'GET') { const r = app.store.get('resonance', b); if (!r) return send(res, { error: '共振结果不存在' }, 404); return send(res, r); }
        return send(res, { error: '共振接口不存在' }, 404);
      }

      return send(res, { error: '接口不存在' }, 404);
    } catch (e) {
      send(res, { error: e.message }, 400);
    }
  });
  return { server, app, async close() { await new Promise(r => server.close(r)); app.close(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.TRS3_PORT ?? 4320);
  const service = createServer();
  service.server.listen(port, '127.0.0.1', () => console.log('trs-third 服务：http://127.0.0.1:' + port));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { await service.close(); process.exit(0); });
}
