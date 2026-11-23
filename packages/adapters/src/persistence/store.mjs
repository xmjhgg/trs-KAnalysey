import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';

export const sha256 = x => createHash('sha256').update(x).digest('hex');

export function atomicWrite(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2));
  fs.renameSync(temporary, file);
}

export function createStore(runtime) {
  fs.mkdirSync(path.join(runtime, 'database'), { recursive: true });
  const db = new DatabaseSync(path.join(runtime, 'database/trs.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS schema_versions(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(kind,id));
    INSERT OR IGNORE INTO schema_versions VALUES(1,datetime('now'));
    CREATE INDEX IF NOT EXISTS records_symbol ON records(kind,json_extract(body,'$.symbol'),updated_at DESC);`);
  const put = db.prepare('INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at');
  return {
    runtime, db,
    put(kind, id, body) { put.run(kind, id, JSON.stringify(body), new Date().toISOString()); return body; },
    get(kind, id) { const r = db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind, id); return r ? JSON.parse(String(r.body)) : null; },
    list(kind) { return db.prepare('SELECT body FROM records WHERE kind=? ORDER BY updated_at DESC,id').all(kind).map(r => JSON.parse(String(r.body))); },
    remove(kind, id) { db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id); },
    transaction(fn) { db.exec('BEGIN IMMEDIATE'); try { const x = fn(); db.exec('COMMIT'); return x; } catch (e) { db.exec('ROLLBACK'); throw e; } },
    close() { db.close(); },
  };
}
