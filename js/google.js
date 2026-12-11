// Real Google Docs / Google Sheets files in the user's Drive (folder "EAAAO").
import { authFetch } from './drive.js';

const D = 'https://www.googleapis.com/drive/v3';
const U = 'https://www.googleapis.com/upload/drive/v3';
const S = 'https://sheets.googleapis.com/v4/spreadsheets';
const JSON_H = { 'Content-Type': 'application/json' };
const MIME = { folder: 'application/vnd.google-apps.folder', doc: 'application/vnd.google-apps.document', sheet: 'application/vnd.google-apps.spreadsheet' };

async function createFile(name, mimeType, parent, media) {
  const meta = JSON.stringify({ name, mimeType, parents: parent ? [parent] : undefined });
  if (!media) {
    const res = await authFetch(`${D}/files?fields=id`, { method: 'POST', headers: JSON_H, body: meta });
    return (await res.json()).id;
  }
  const b = 'eaaao_b';
  const res = await authFetch(`${U}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: ${media.type}\r\n\r\n${media.body}\r\n--${b}--`,
  });
  return (await res.json()).id;
}
export const createFolder = (name, parent) => createFile(name, MIME.folder, parent);
export const renameFile = (id, name) => authFetch(`${D}/files/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ name }) });
export const trashFile = (id) => authFetch(`${D}/files/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ trashed: true }) });

/* ---------------- Google Docs ---------------- */
const toPt = (html) => html.replace(/calc\(\s*([\d.]+)\s*\*\s*var\(--fk\)\)/g, '$1pt');
const wrapHtml = (html, size) => `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:${size}pt}</style></head><body>${toPt(html)}</body></html>`;
const hex = (c) => (c ? '#' + ['red', 'green', 'blue'].map((k) => Math.round((c[k] || 0) * 255).toString(16).padStart(2, '0')).join('') : null);
const rgbOf = (h) => ({ red: parseInt(h.slice(1, 3), 16) / 255, green: parseInt(h.slice(3, 5), 16) / 255, blue: parseInt(h.slice(5, 7), 16) / 255 });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const createDoc = (name, parent, html = '', size = 18) =>
  createFile(name, MIME.doc, parent, { type: 'text/html; charset=UTF-8', body: wrapHtml(html, size) });
export const saveDoc = (id, html, size) =>
  authFetch(`${U}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'text/html; charset=UTF-8' }, body: wrapHtml(html, size) });

export async function loadDoc(id) {
  const doc = await (await authFetch(`https://docs.googleapis.com/v1/documents/${id}`)).json();
  const lists = doc.lists || {};
  let out = '', open = null;
  const close = () => { if (open) { out += `</${open.tag}>`; open = null; } };
  for (const el of doc.body?.content || []) {
    const p = el.paragraph;
    if (!p) continue;
    let inner = '';
    for (const e of p.elements || []) {
      const t = e.textRun;
      if (!t) continue;
      const text = t.content.replace(/\n$/, '');
      if (!text) continue;
      const st = t.textStyle || {}, css = [];
      if (st.bold) css.push('font-weight:700');
      if (st.italic) css.push('font-style:italic');
      if (st.underline) css.push('text-decoration:underline');
      if (st.fontSize?.magnitude) css.push(`font-size:calc(${st.fontSize.magnitude} * var(--fk))`);
      const fg = hex(st.foregroundColor?.color?.rgbColor), bg = hex(st.backgroundColor?.color?.rgbColor);
      if (fg) css.push(`color:${fg}`);
      if (bg) css.push(`background-color:${bg}`);
      inner += `<span style="${css.join(';')}">${esc(text).replace(/\u000b/g, '<br>')}</span>`;
    }
    const ps = p.paragraphStyle || {}, pcss = [];
    const al = { CENTER: 'center', END: 'right', JUSTIFIED: 'justify' }[ps.alignment];
    if (al) pcss.push(`text-align:${al}`);
    if (!p.bullet && ps.indentStart?.magnitude) pcss.push(`margin-left:${ps.indentStart.magnitude}pt`);
    const attr = pcss.length ? ` style="${pcss.join(';')}"` : '';
    if (p.bullet) {
      const lvl = lists[p.bullet.listId]?.listProperties?.nestingLevels?.[p.bullet.nestingLevel || 0] || {};
      const tag = /DECIMAL|ALPHA|ROMAN/.test(lvl.glyphType || '') ? 'ol' : 'ul';
      if (!open || open.tag !== tag || open.id !== p.bullet.listId) { close(); out += `<${tag}>`; open = { tag, id: p.bullet.listId }; }
      out += `<li${attr}>${inner || '<br>'}</li>`;
    } else { close(); out += `<div${attr}>${inner || '<br>'}</div>`; }
  }
  close();
  return out;
}

/* ---------------- Google Sheets ---------------- */
const sheetBatch = (id, requests) => authFetch(`${S}/${id}:batchUpdate`, { method: 'POST', headers: JSON_H, body: JSON.stringify({ requests }) });

export async function createSheet(name, parent) {
  const id = await createFile(name, MIME.sheet, parent);
  try {
    await sheetBatch(id, [{ updateSheetProperties: { properties: { sheetId: 0, gridProperties: { rowCount: 100, columnCount: 26 } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } }]);
  } catch (e) { console.error(e); }
  return id;
}

const SIDES = [['top', 't'], ['bottom', 'b'], ['left', 'l'], ['right', 'r']];
function fromApi(cv) {
  const x = {}, u = cv.userEnteredValue;
  const val = u && (u.formulaValue ?? u.stringValue ?? u.numberValue ?? u.boolValue);
  if (val !== undefined && val !== null) {
    x.v = String(val);
    if (u.formulaValue !== undefined && cv.formattedValue !== undefined) x.fv = cv.formattedValue;
  }
  const f = cv.userEnteredFormat;
  if (f) {
    x._f = f;
    const t = f.textFormat || {};
    if (t.bold) x.b = 1;
    if (t.italic) x.i = 1;
    if (t.underline) x.u = 1;
    if (t.fontSize && t.fontSize !== 10) x.s = t.fontSize;
    const fg = hex(t.foregroundColorStyle?.rgbColor || t.foregroundColor);
    if (fg && fg !== '#000000') x.c = fg;
    const bg = hex(f.backgroundColorStyle?.rgbColor || f.backgroundColor);
    if (bg && bg !== '#ffffff') x.g = bg;
    if (f.horizontalAlignment && f.horizontalAlignment !== 'HORIZONTAL_ALIGN_UNSPECIFIED') x.a = f.horizontalAlignment.toLowerCase();
    if (f.wrapStrategy === 'WRAP' || f.wrapStrategy === 'LEGACY_WRAP') x.w = 'wrap';
    else if (f.wrapStrategy === 'CLIP') x.w = 'clip';
    for (const [k, s] of SIDES) {
      const bd = f.borders?.[k];
      if (bd?.style && bd.style !== 'NONE') (x.bd ||= {})[s] = `${bd.style}|${hex(bd.colorStyle?.rgbColor || bd.color) || '#000000'}`;
    }
  }
  return Object.keys(x).length ? x : null;
}
function toApi(x) {
  if (!x) return {};
  const out = {}, v = x.v;
  if (v !== undefined && v !== '') out.userEnteredValue = v[0] === '=' ? { formulaValue: v } : /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) ? { numberValue: Number(v) } : { stringValue: v };
  if (x._f || ['b', 'i', 'u', 's', 'c', 'g', 'a', 'w', 'bd'].some((k) => x[k])) {
    const f = { ...(x._f || {}) }, t = { ...(f.textFormat || {}) };
    t.bold = !!x.b; t.italic = !!x.i; t.underline = !!x.u;
    if (x.s) t.fontSize = x.s; else delete t.fontSize;
    delete t.foregroundColor; delete t.foregroundColorStyle;
    if (x.c) t.foregroundColorStyle = { rgbColor: rgbOf(x.c) };
    f.textFormat = t;
    delete f.backgroundColor; delete f.backgroundColorStyle;
    if (x.g) f.backgroundColorStyle = { rgbColor: rgbOf(x.g) };
    if (x.a) f.horizontalAlignment = x.a.toUpperCase(); else delete f.horizontalAlignment;
    if (x.w) f.wrapStrategy = x.w === 'wrap' ? 'WRAP' : 'CLIP'; else delete f.wrapStrategy;
    const bds = {};
    for (const [k, s] of SIDES) if (x.bd?.[s]) { const [st, col] = x.bd[s].split('|'); bds[k] = { style: st, colorStyle: { rgbColor: rgbOf(col) } }; }
    if (Object.keys(bds).length) f.borders = bds; else delete f.borders;
    out.userEnteredFormat = f;
  }
  return out;
}

export async function loadSheet(id) {
  const fields = 'sheets(properties(sheetId,gridProperties(rowCount,columnCount)),merges,data(rowData(values(userEnteredValue,formattedValue,userEnteredFormat)),rowMetadata(pixelSize),columnMetadata(pixelSize)))';
  const sh = (await (await authFetch(`${S}/${id}?includeGridData=true&fields=${encodeURIComponent(fields)}`)).json()).sheets[0];
  const gp = sh.properties.gridProperties;
  const R = Math.min(gp.rowCount, 500), C = Math.min(gp.columnCount, 52);
  const d = sh.data?.[0] || {}, cells = {}, colw = {}, rowh = {};
  (d.rowData || []).forEach((row, r) => (row.values || []).forEach((cv, c) => {
    if (r < R && c < C) { const x = fromApi(cv); if (x) cells[`${r},${c}`] = x; }
  }));
  (d.columnMetadata || []).forEach((m, c) => { if (c < C && m.pixelSize && m.pixelSize !== 100) colw[c] = m.pixelSize; });
  (d.rowMetadata || []).forEach((m, r) => { if (r < R && m.pixelSize && m.pixelSize !== 21) rowh[r] = m.pixelSize; });
  const merges = (sh.merges || [])
    .map((g) => ({ r1: g.startRowIndex, r2: g.endRowIndex - 1, c1: g.startColumnIndex, c2: g.endColumnIndex - 1 }))
    .filter((g) => g.r2 < R && g.c2 < C);
  return { sheetId: sh.properties.sheetId, R, C, cells, merges, colw, rowh, extraR: gp.rowCount - R, extraC: gp.columnCount - C };
}

export async function saveSheet(id, m) {
  const sid = m.sheetId ?? 0;
  const whole = { sheetId: sid, startRowIndex: 0, endRowIndex: m.R, startColumnIndex: 0, endColumnIndex: m.C };
  const rows = Array.from({ length: m.R }, (_, r) => ({ values: Array.from({ length: m.C }, (_, c) => toApi(m.cells[`${r},${c}`])) }));
  const dim = (dimension, start, end, px) => ({ updateDimensionProperties: { range: { sheetId: sid, dimension, startIndex: start, endIndex: end }, properties: { pixelSize: px }, fields: 'pixelSize' } });
  await sheetBatch(id, [
    { updateSheetProperties: { properties: { sheetId: sid, gridProperties: { rowCount: m.R + (m.extraR || 0), columnCount: m.C + (m.extraC || 0) } }, fields: 'gridProperties.rowCount,gridProperties.columnCount' } },
    { unmergeCells: { range: whole } },
    { updateCells: { range: whole, rows, fields: 'userEnteredValue,userEnteredFormat' } },
    ...m.merges.map((g) => ({ mergeCells: { range: { sheetId: sid, startRowIndex: g.r1, endRowIndex: g.r2 + 1, startColumnIndex: g.c1, endColumnIndex: g.c2 + 1 }, mergeType: 'MERGE_ALL' } })),
    dim('COLUMNS', 0, m.C, 96), dim('ROWS', 0, m.R, 28),
    ...Object.entries(m.colw).map(([c, w]) => dim('COLUMNS', +c, +c + 1, w)),
    ...Object.entries(m.rowh).map(([r, h]) => dim('ROWS', +r, +r + 1, h)),
  ]);
}

/* ---------------- Files: list, upload, download, export ---------------- */
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function listFiles(folderId) {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const fields = encodeURIComponent('files(id,name,mimeType,size,webViewLink)');
  const res = await authFetch(`${D}/files?q=${q}&fields=${fields}&orderBy=createdTime%20desc&pageSize=200`);
  return (await res.json()).files || [];
}
export const downloadMedia = async (id) => (await authFetch(`${D}/files/${id}?alt=media`)).blob();
export const exportFile = async (id, mime) => (await authFetch(`${D}/files/${id}/export?mimeType=${encodeURIComponent(mime)}`)).blob();

export async function uploadFile(file, parent) {
  const type = file.type || 'application/octet-stream';
  const meta = JSON.stringify({ name: file.name, parents: [parent] });
  const init = await authFetch(`${U}/files?uploadType=resumable&fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type }, body: meta,
  });
  const loc = init.headers.get('Location');
  if (loc) {
    const res = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': type }, body: file });
    if (!res.ok) throw new Error(`Upload ${res.status}`);
    return (await res.json()).id;
  }
  const b = 'eaaao_b'; // fallback when the browser hides the upload address
  const res = await authFetch(`${U}/files?uploadType=multipart&fields=id`, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` },
    body: new Blob([`--${b}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`, file, `\r\n--${b}--`]),
  });
  return (await res.json()).id;
}
export const createText = (name, parent, text) => createFile(name, 'text/plain', parent, { type: 'text/plain; charset=UTF-8', body: text });
export const updateText = (id, text) => authFetch(`${U}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=UTF-8' }, body: text });
