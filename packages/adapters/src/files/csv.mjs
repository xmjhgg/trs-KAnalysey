export function readCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
      row.push(cell); cell = '';
      if (c !== ',') { if (c === '\r' && text[i + 1] === '\n') i++; if (row.some(x => x.trim())) rows.push(row); row = []; }
    } else cell += c;
  }
  if (quoted) throw new Error('CSV 引号未闭合');
  if (cell || row.length) { row.push(cell); if (row.some(x => x.trim())) rows.push(row); }
  if (rows.length < 2) throw new Error('CSV 没有数据');
  const headers = rows.shift().map(x => x.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw new Error('CSV 列名重复');
  return { headers, rows: rows.map((values, i) => { if (values.length !== headers.length) throw new Error(`第 ${i + 2} 行列数不符`); return Object.fromEntries(headers.map((h, j) => [h, values[j].trim()])); }) };
}

export function writeCsv(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const cell = x => { const s = x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x); return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s; };
  return [keys.join(','), ...rows.map(row => keys.map(k => cell(row[k])).join(','))].join('\n') + '\n';
}
