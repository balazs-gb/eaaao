import { signIn } from './auth.js';
import { readJson, writeJson, deleteFile } from './drive.js';
import { mountDoc, mountSheet } from './editors.js';
import { createFolder, createDoc, createSheet, loadDoc, saveDoc, loadSheet, saveSheet, renameFile, trashFile, listFiles, downloadMedia, exportFile, uploadFile, createText, updateText, DOCX, XLSX } from './google.js';
import { makeZip } from './zip.js';
import { initDashes } from './dash.js';
import { mountTimeline, zoomHtml, ymd } from './timeline.js';

const app = document.getElementById('app');
initDashes(app);
const FILE = 'projects.json';
const state = { email: null, root: null, projects: [], pdata: {}, covers: {} };
let active = null; // the open document / data editor
let lastDrag = 0; // time of the last project drag, so the click after a drag is ignored
document.addEventListener('visibilitychange', () => { if (document.hidden) active?.flush(); });
const TABS = [['overview', 'Overview'], ['tasks', 'Tasks'], ['docs', 'Documentation'], ['data', 'Data'], ['storage', 'Storage']];
const COLS = [['todo', 'To Do'], ['progress', 'In Progress'], ['done', 'Done']];
const blank = () => ({ tasks: [], docs: [], data: [], finish: '', archive: [], periods: [], notes: [], notesArchive: [] });
const uid = () => crypto.randomUUID();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.`;
};

/* ---------- icons & small templates ---------- */
const svg = (d) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  edit: svg('M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z'),
  down: svg('M6 4h12M12 4v13M7 12l5 5 5-5'),
  x: svg('M5 5l14 14M19 5L5 19'),
  arrow: svg('M20 12H4M10 6l-6 6 6 6'),
  open: svg('M14 4h6v6M20 4L10 14M18 14v6H4V6h6'),
  lines: svg('M3 5h18M7 12h14M5 19h12'),
  plus: svg('M12 4v16M4 12h16'),
  archive: svg('M3 4h18v4H3zM5 8v12h14V8M10 12h4'),
};
const DOTS = '<svg class="dots" viewBox="0 0 10 38" aria-hidden="true"><circle cx="5" cy="5" r="5"/><circle cx="5" cy="19" r="5"/><circle cx="5" cy="33" r="5"/></svg>';
const menuHtml = (cls, items) => `<div class="menu ${cls}" hidden>${items.map(([a, l, i, c]) =>
  `<button class="menu-item ${c || ''}" type="button" data-act="${a}"><span>${l}</span>${i}</button>`).join('')}</div>`;
const PROJECT_MENU = [['rename', 'Rename', ICON.edit], ['download', 'Download', ICON.down], ['delete', 'Delete', ICON.x, 'danger']];
const itemMenu = (kind) => [['rename', 'Rename', ICON.edit], ['download', kind === 'docs' ? 'Download Word' : 'Download Excel', ICON.down],
  ['open', kind === 'docs' ? 'Open in Docs' : 'Open in Sheets', ICON.open], ['delete', 'Delete', ICON.x, 'danger']];
const STORE_MENU = [['download', 'Download', ICON.down], ['delete', 'Delete', ICON.x, 'danger']];
const PALETTE = ['#c85555', '#c8844f', '#c8b24f', '#9cc850', '#56c85a', '#52c86e', '#52c8a6', '#52c0c8', '#52a8c8',
  '#529bc8', '#5283c8', '#526dc8', '#5660c8', '#7452c8', '#9a52c8', '#c852c0', '#c85283'];
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg>';
const paletteHtml = `<div class="menu palette" hidden><div class="dots-grid">${PALETTE.map((c) => `<button class="cdot" type="button" data-pick="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}<span class="cdot plus">${PLUS}<input type="color" data-cardcolor value="#52c8a5" aria-label="Custom color"></span></div><button class="add-img" type="button" data-addimg>Add image</button></div>`;
const lum = (h) => { const n = parseInt(h.slice(1), 16), f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
const safe = (n) => n.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'file';

/* ---------- theme: gradient pages, dark project pages, project accent color ---------- */
const DEFAULT_ACCENT = '#4c51f3';
const accentOf = (p) => p.color || p.imageColor || DEFAULT_ACCENT;
function setTheme(kind, accent) {
  document.body.classList.toggle('grad', kind === 'grad');
  document.body.classList.toggle('proj', kind === 'proj');
  document.documentElement.style.setProperty('--accent', accent || DEFAULT_ACCENT);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', kind === 'proj' ? '#242424' : '#4c51f3');
}
async function avgColor(blob) {
  const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
  c.width = c.height = 16;
  const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0, 16, 16);
  const px = x.getImageData(0, 0, 16, 16).data;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
  const n = px.length / 4, h = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}
const coverPromises = {};
const coverUrl = (id) => (state.covers[id] ? Promise.resolve(state.covers[id])
  : (coverPromises[id] ||= downloadMedia(id).then((b) => (state.covers[id] = URL.createObjectURL(b)))));
const colorJobs = new Set();
async function fillImageColor(p) {
  if (colorJobs.has(p.id)) return;
  colorJobs.add(p.id);
  try {
    p.imageColor = await avgColor(await (await fetch(await coverUrl(p.imageId))).blob());
    if (location.hash.includes(p.id)) document.documentElement.style.setProperty('--accent', accentOf(p));
    save(null);
  } catch (e) { console.error(e); }
}

/* ---------- small helpers ---------- */
let toastEl = null, toastTimer = null;
function toast(msg, ms = 3500) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.append(toastEl); }
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
}
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- popup dialog ---------- */
function dialog({ title, message = '', value = null, ok = 'OK', danger = false, extra = '' }) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'overlay';
    el.innerHTML = `<div class="dialog" role="dialog" aria-modal="true"><h2>${esc(title)}</h2>
      ${message ? `<p>${esc(message)}</p>` : ''}
      ${value !== null ? `<input class="field" maxlength="120" value="${esc(value)}">` : ''}
      <div class="dialog-actions"><button type="button" class="btn-ghost" data-r="cancel">Cancel</button>
      ${extra ? `<button type="button" class="btn-solid danger" data-r="extra">${esc(extra)}</button>` : ''}
      <button type="button" class="btn-solid ${danger ? 'danger' : ''}" data-r="ok">${esc(ok)}</button></div></div>`;
    document.body.append(el);
    const t0 = Date.now();
    const input = el.querySelector('input');
    (input || el.querySelector('[data-r=ok]')).focus();
    input?.select();
    const done = (r) => {
      document.removeEventListener('keydown', onKey);
      el.remove();
      resolve(r === 'cancel' ? null : { action: r, value: input ? input.value.trim() : '' });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done('cancel');
      if (e.key === 'Enter' && input) done('ok');
    };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', (e) => {
      if (Date.now() - t0 < 450) return;
      const r = e.target.closest('[data-r]')?.dataset.r;
      if (r) done(r); else if (e.target === el) done('cancel');
    });
  });
}

/* ---------- saving ---------- */
const toSignIn = (msg) => { state.email = null; renderSignIn(msg); };
async function save(p, withData = true) {
  if (p) p.modified = new Date().toISOString();
  try {
    if (p && withData) await writeJson(`p-${p.id}.json`, state.pdata[p.id]);
    await writeJson(FILE, { version: 1, root: state.root, projects: state.projects });
  } catch (err) {
    console.error(err);
    toSignIn('Could not save to Google Drive. Please sign in again.');
  }
}

/* ---------- sign in ---------- */
function renderSignIn(msg = '') {
  setTheme('grad');
  app.innerHTML = `<section class="screen signin">
    <div class="brand"><h1 class="logo">EAAAO</h1><p class="tagline">Everything Anywhere All At Once</p></div>
    <div class="signin-actions"><button class="btn-primary" id="signin" type="button">Sign in</button>
    <p class="form-error" role="alert">${esc(msg)}</p></div></section>`;
  document.getElementById('signin').addEventListener('click', onSignIn);
}

async function onSignIn(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  try {
    state.email = await signIn();
    const data = await readJson(FILE, { version: 1, projects: [] });
    state.root = data.root || null;
    state.projects = data.projects || [];
    route();
  } catch (err) {
    console.error(err);
    const m = err.message || '';
    toSignIn(m === 'not_allowed' ? 'This Google account does not have access.'
      : m.includes('popup_closed') ? 'Sign-in was cancelled.'
      : m.includes('popup_failed') ? 'The sign-in popup was blocked. Allow popups for this site.'
      : 'Sign-in failed. Check the browser console for details.');
  }
}

/* ---------- projects list ---------- */
function renderProjects() {
  setTheme('grad');
  const cards = state.projects.map((p) => `
    <article class="card project-card${p.color && lum(p.color) < 0.5 ? ' on' : ''}" data-id="${p.id}" tabindex="0" role="link"${p.color ? ` style="background:${p.color}"` : ''}>
      <h2 class="card-title">${esc(p.name)}</h2>
      <button class="kebab" type="button" aria-label="Project options" data-kebab>${DOTS}</button>
      ${menuHtml('', PROJECT_MENU)}
      <p class="card-meta">Last modified: ${fmtDate(p.modified)}</p>
      <button class="swatch-btn" type="button" aria-label="Card color" data-colorbtn></button>
      ${paletteHtml}
    </article>`).join('');
  app.innerHTML = `<section class="screen projects"><h1 class="page-title">PROJECTS</h1>
    <div class="card-grid">${cards}<button class="card new-card" type="button" data-new="project"><span class="card-title">New project</span></button></div></section>`;
  state.projects.filter((p) => p.imageId).forEach((p) => {
    const card = app.querySelector(`.project-card[data-id="${p.id}"]`);
    const apply = (url) => {
      if (!card) return;
      card.classList.add('on');
      card.style.backgroundImage = `linear-gradient(rgba(20,28,40,.4), rgba(20,28,40,.4)), url(${url})`;
      card.style.backgroundSize = 'cover'; card.style.backgroundPosition = 'center';
    };
    coverUrl(p.imageId).then(apply).catch(console.error);
    if (!p.imageColor && !p.color) fillImageColor(p);
  });
}
function setProjectColor(p, color) {
  const old = p.imageId;
  p.color = color; delete p.imageId; delete p.imageColor;
  renderProjects(); save(null);
  if (old) trashFile(old).catch(console.error);
}
function pickImage(p) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    toast('Uploading image…', 0);
    try {
      const bmp = await createImageBitmap(file), k = Math.min(1, 1000 / bmp.width);
      const cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85));
      const id = await uploadFile(new File([blob], 'cover.jpg', { type: 'image/jpeg' }), await projectFolder(p));
      const old = p.imageId;
      p.imageColor = await avgColor(blob);
      p.imageId = id; delete p.color;
      state.covers[id] = URL.createObjectURL(blob);
      renderProjects(); save(null); toast('Image added');
      if (old) trashFile(old).catch(console.error);
    } catch (err) { console.error(err); toast('Could not add the image'); }
  };
  input.click();
}

async function createProject() {
  const r = await dialog({ title: 'New project', value: '', ok: 'Create' });
  if (!r?.value) return;
  const now = new Date().toISOString();
  state.projects.push({ id: uid(), name: r.value, created: now, modified: now });
  renderProjects();
  save(null);
}
async function renameProject(p) {
  const r = await dialog({ title: 'Rename project', value: p.name, ok: 'Save' });
  if (!r?.value || r.value === p.name) return;
  p.name = r.value;
  if (p.folderId) renameFile(p.folderId, p.name).catch(console.error);
  renderProjects();
  save(p, false);
}
async function downloadProject(p) {
  toast('Preparing the download…', 0);
  try {
    const d = state.pdata[p.id] ?? { ...blank(), ...(await readJson(`p-${p.id}.json`, blank())) };
    const files = [{ name: 'Tasks.txt', blob: new Blob([tasksText(p, d)], { type: 'text/plain' }) }], used = new Set(['Tasks.txt']);
    const add = (folder, name, ext, blob) => {
      let n = `${folder}/${safe(name)}${ext}`, i = 2;
      while (used.has(n)) n = `${folder}/${safe(name)} (${i++})${ext}`;
      used.add(n); files.push({ name: n, blob });
    };
    for (const it of d.docs) if (it.fileId) { toast(`Exporting ${it.name}…`, 0); add('Documentation', it.name, '.docx', await exportFile(it.fileId, DOCX)); }
    for (const it of d.data) if (it.fileId) { toast(`Exporting ${it.name}…`, 0); add('Data', it.name, '.xlsx', await exportFile(it.fileId, XLSX)); }
    if (p.storageId) for (const f of await listFiles(p.storageId)) { toast(`Adding ${f.name}…`, 0); add('Storage', f.name, '', await downloadMedia(f.id)); }
    toast('Creating the zip…', 0);
    saveBlob(await makeZip(files), `${safe(p.name)}.zip`);
    toast('Download ready');
  } catch (err) { console.error(err); toast('Could not create the download'); }
}
async function deleteProject(p) {
  const r = await dialog({ title: 'Delete project?', message: `"${p.name}" and everything in it will be deleted. This cannot be undone.`, ok: 'Delete', danger: true });
  if (!r) return;
  state.projects = state.projects.filter((x) => x.id !== p.id);
  delete state.pdata[p.id];
  if (p.folderId) trashFile(p.folderId).catch(console.error);
  renderProjects();
  save(null);
  deleteFile(`p-${p.id}.json`).catch(console.error);
}

/* ---------- project page ---------- */
const listBody = (kind, label) => (p, d) => `<div class="list">
  <button class="item-new" type="button" data-new="${kind}">New ${label}</button>
  ${d[kind].map((i) => `<div class="item" data-kind="${kind}" data-id="${i.id}"><span>${esc(i.name)}</span>
    <button class="kebab-i" type="button" aria-label="Options" data-kebab>${DOTS}</button>${menuHtml('small', itemMenu(kind))}</div>`).join('')}</div>`;

const BODY = {
  overview: (p, d) => `<h1 class="ov-title">${esc(p.name)}</h1>
    <div class="dates"><span>Start Date: ${fmtDate(p.created)}</span>
    <button class="date-btn" type="button" data-finish>Projected Finish Date: ${esc(d.finish || 'not set')}</button></div>
    <div class="notes-head"><h2>Notes:</h2><button class="note-add" type="button" data-addnote aria-label="Add note">${ICON.plus}</button></div>
    <div class="notes">${(d.notes || []).map((n) => `<div class="note${lum(accentOf(p)) >= 0.5 ? ' dk' : ''}" data-nid="${n.id}">${esc(n.text)}</div>`).join('')}</div>
    <div class="ongoing"><h2>Current ongoing tasks:</h2><div class="chips">
      ${d.tasks.filter((t) => t.status === 'progress').map((t) => `<a class="chip" href="#/project/${p.id}/tasks">${esc(t.text)}</a>`).join('')}</div></div>
    <div class="lists">
      <div><h2>Documentation:</h2>${d.docs.map((i) => `<a href="#/project/${p.id}/docs/${i.id}">${esc(i.name)}</a>`).join('')}</div>
      <div><h2>Data:</h2>${d.data.map((i) => `<a href="#/project/${p.id}/data/${i.id}">${esc(i.name)}</a>`).join('')}</div></div>`,
  tasks: (p, d) => `<div class="board">${COLS.map(([k, l]) => `<section class="col-wrap"><h2>${l}</h2>
    <div class="col ${k}" data-status="${k}">${d.tasks.filter((t) => t.status === k).map((t) => `<div class="task" data-id="${t.id}">${esc(t.text)}</div>`).join('')}
    ${k === 'todo' ? '<button class="new-task" type="button" data-new="tasks">New task</button>' : ''}</div></section>`).join('')}</div>`,
  docs: listBody('docs', 'Document'),
  data: listBody('data', 'Data'),
  storage: () => `<div class="storage"><button class="add-tile" type="button" data-new="storage">Add New</button></div>`,
};

function renderProject(p, tab, item = null, view = null) {
  setTheme('proj', accentOf(p));
  if (p.imageId && !p.color && !p.imageColor) fillImageColor(p);
  const d = state.pdata[p.id];
  const isTL = tab === 'tasks' && view === 'timeline';
  const headRow = tab === 'overview' ? '' : `<div class="head-row"><span>${isTL ? zoomHtml() : ''}</span><h1 class="ov-title">${esc(p.name)}</h1><span>${tab === 'tasks' ? `<a class="tl-btn" href="#/project/${p.id}/${isTL ? 'tasks' : 'timeline'}">Timeline ${ICON.lines}</a>` : ''}</span></div>`;
  const link = (k, l, cls) => `<a class="${cls}${k === tab ? ' active' : ''}" href="#/project/${p.id}/${k}">${l}</a>`;
  app.innerHTML = `<section class="screen project" data-tab="${tab}">
    <header class="phead">
      <a class="back-d" href="#">${ICON.arrow}PROJECTS</a>
      <nav class="tabs">${TABS.map(([k, l]) => link(k, l, 'tab')).join('')}</nav>
      <div class="mhead">
        <div class="mtop"><a class="back-m" href="${tab === 'overview' ? '#' : `#/project/${p.id}/overview`}" aria-label="Back">${ICON.arrow}</a><span class="mname">${esc(p.name)}</span></div>
        <div class="mbar"><h1 class="mtitle">${isTL ? 'TIMELINE' : TABS.find((t) => t[0] === tab)[1].toUpperCase()}</h1>
        <button class="kebab-m" type="button" aria-label="Menu" data-kebab>${DOTS}</button></div>
        <div class="tabmenu" hidden>${TABS.map(([k, l]) => link(k, l, 'mi')).join('')}</div>
      </div></header>
    <div class="tab-body">${item ? '<div class="editor"></div>' : headRow + (isTL ? '<div class="tl-host"></div>' : BODY[tab](p, d))}</div></section>`;
  if (tab === 'tasks' && !isTL) initDrag(p);
  if (tab === 'storage') loadStorage(p);
  if (isTL) {
    mountTimeline(app.querySelector('.tl-host'), app, d, {
      error: (m) => toast(m),
      addPeriod: (name, s, e) => { d.periods.push({ id: uid(), name, s, e }); route(); save(p); syncTasks(p); },
      editPeriod: async (id) => {
        const per = d.periods.find((x) => x.id === id);
        const r = await dialog({ title: 'Timeline period', message: `${ymd(per.s)} - ${ymd(per.e)}`, value: per.name, ok: 'Save', extra: 'Delete' });
        if (!r) return;
        if (r.action === 'extra') d.periods.splice(d.periods.indexOf(per), 1); else if (r.value) per.name = r.value;
        route(); save(p); syncTasks(p);
      },
    });
  }
  if (item) {
    const docs = tab === 'docs';
    active = (docs ? mountDoc : mountSheet)(app.querySelector('.editor'), item, {
      size: item.size,
      load: () => (docs ? loadDoc(item.fileId) : loadSheet(item.fileId)),
      save: async (payload) => {
        if (docs) { await saveDoc(item.fileId, payload.html, payload.size); item.size = payload.size; }
        else await saveSheet(item.fileId, payload);
        await save(p);
      },
      rename: async () => {
        const r = await dialog({ title: 'Rename', value: item.name, ok: 'Save' });
        if (!r?.value) return null;
        item.name = r.value;
        renameFile(item.fileId, item.name).catch(console.error);
        return r.value;
      },
    });
  }
}

async function projectFolder(p) {
  if (!state.root) state.root = await createFolder('EAAAO');
  if (!p.folderId) p.folderId = await createFolder(p.name, state.root);
  await save(null);
  return p.folderId;
}
const fileError = () => dialog({ title: 'Could not create the file', message: 'Check that the Google Docs API and Google Sheets API are enabled in your Google Cloud project, then sign in again.' });
async function newItem(p, kind) {
  const r = await dialog({ title: kind === 'docs' ? 'New document' : 'New data', value: '', ok: 'Create' });
  if (!r?.value) return;
  try {
    const folder = await projectFolder(p);
    const fileId = kind === 'docs' ? await createDoc(r.value, folder) : await createSheet(r.value, folder);
    state.pdata[p.id][kind].push({ id: uid(), name: r.value, fileId });
  } catch (err) { console.error(err); return fileError(); }
  route(); save(p);
}
// items made before the real files existed get a Google file the first time they are opened
async function ensureFile(p, kind, item) {
  if (item.fileId) return;
  const folder = await projectFolder(p);
  if (kind === 'docs') item.fileId = await createDoc(item.name, folder, item.content || '', item.size || 18);
  else {
    item.fileId = await createSheet(item.name, folder);
    const cells = {};
    for (const [k, x] of Object.entries(item.cells || {})) {
      const m = /^([A-Z]+)(\d+)$/.exec(k);
      if (m) cells[`${+m[2] - 1},${[...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1}`] = x;
    }
    if (Object.keys(cells).length) await saveSheet(item.fileId, { sheetId: 0, R: 100, C: 26, cells, merges: [], colw: {}, rowh: {} });
  }
  delete item.content; delete item.cells;
  await save(p);
}
async function itemAction(p, kind, id, act) {
  const list = state.pdata[p.id][kind];
  const it = list.find((x) => x.id === id);
  if (act === 'open') { window.open(`https://docs.google.com/${kind === 'docs' ? 'document' : 'spreadsheets'}/d/${it.fileId}/edit`, '_blank'); return; }
  if (act === 'download') {
    toast('Preparing the download…', 0);
    try {
      saveBlob(await exportFile(it.fileId, kind === 'docs' ? DOCX : XLSX), `${safe(it.name)}${kind === 'docs' ? '.docx' : '.xlsx'}`);
      toast('Download ready');
    } catch (err) { console.error(err); toast('Could not download the file'); }
    return;
  }
  if (act === 'rename') {
    const r = await dialog({ title: 'Rename', value: it.name, ok: 'Save' });
    if (!r?.value) return;
    it.name = r.value;
    if (it.fileId) renameFile(it.fileId, it.name).catch(console.error);
  } else {
    const r = await dialog({ title: 'Delete?', message: `"${it.name}" will be moved to the trash in your Google Drive.`, ok: 'Delete', danger: true });
    if (!r) return;
    list.splice(list.indexOf(it), 1);
    if (it.fileId) trashFile(it.fileId).catch(console.error);
  }
  route(); save(p);
}

/* ---------- storage ---------- */
async function storageFolder(p) {
  if (!p.storageId) { p.storageId = await createFolder('Storage', await projectFolder(p)); await save(null); }
  return p.storageId;
}
async function loadStorage(p) {
  if (!p.storageId) return;
  const box = app.querySelector('.storage');
  try {
    const files = await listFiles(p.storageId);
    if (!box || box !== app.querySelector('.storage')) return;
    box.insertAdjacentHTML('beforeend', files.map((f) => `<div class="thumb" data-fid="${f.id}" data-name="${esc(f.name)}" data-link="${esc(f.webViewLink || '')}">
      <img alt="" hidden><span class="ext">${esc((f.name.split('.').pop() || '').slice(0, 5))}</span><span class="tname">${esc(f.name)}</span>
      <button class="kebab-i" type="button" aria-label="Options" data-kebab>${DOTS}</button>${menuHtml('small', STORE_MENU)}</div>`).join(''));
    for (const f of files) {
      if (!f.mimeType?.startsWith('image/') || Number(f.size) > 8e6) continue;
      const th = box.querySelector(`.thumb[data-fid="${f.id}"]`);
      if (!th) continue;
      try {
        const url = URL.createObjectURL(await downloadMedia(f.id));
        const img = th.querySelector('img');
        img.src = url; img.hidden = false; th.querySelector('.ext').hidden = true;
      } catch (e) { console.error(e); }
    }
  } catch (err) { console.error(err); toast('Could not load the files'); }
}
function addStorage(p) {
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true;
  input.onchange = async () => {
    const files = [...input.files];
    try {
      for (const [i, f] of files.entries()) {
        if (f.size > 100 * 1024 * 1024) { toast(`${f.name} is over 100 MB and was skipped`); await new Promise((r) => setTimeout(r, 1800)); continue; }
        toast(`Uploading ${f.name} (${i + 1}/${files.length})…`, 0);
        await uploadFile(f, await storageFolder(p));
      }
      toast('Upload finished');
    } catch (err) { console.error(err); toast('Upload failed'); }
    route();
  };
  input.click();
}
async function storageAction(p, th, act) {
  const id = th.dataset.fid, name = th.dataset.name;
  if (act === 'download') {
    toast(`Downloading ${name}…`, 0);
    try { saveBlob(await downloadMedia(id), name); toast('Download ready'); } catch (err) { console.error(err); toast('Could not download the file'); }
  } else {
    const r = await dialog({ title: 'Delete file?', message: `"${name}" will be moved to the trash in your Google Drive.`, ok: 'Delete', danger: true });
    if (!r) return;
    trashFile(id).then(() => route()).catch(() => toast('Could not delete the file'));
  }
}
async function editFinish(p) {
  const d = state.pdata[p.id];
  const r = await dialog({ title: 'Projected finish date', message: 'Format: 2027.03.01.', value: d.finish, ok: 'Save' });
  if (!r) return;
  d.finish = r.value;
  route(); save(p);
}

/* ---------- tasks ---------- */
const taskTimers = {};
function tasksText(p, d) {
  const now = new Date(), two = (n) => String(n).padStart(2, '0');
  const list = (st) => { const l = d.tasks.filter((x) => x.status === st); return l.length ? l.map((x) => `- ${x.text}`).join('\n') : '(none)'; };
  const per = (d.periods || []).length ? d.periods.map((x) => `- ${x.name}  (${ymd(x.s)} - ${ymd(x.e)})`).join('\n') : '(none)';
  const indent = (t) => t.replace(/\n/g, '\n  ');
  const notes = (d.notes || []).length ? d.notes.map((x) => `- ${indent(x.text)}`).join('\n') : '(none)';
  const narch = (d.notesArchive || []).length ? d.notesArchive.map((x) => `- ${indent(x.text)}  (archived ${fmtDate(new Date(x.archivedAt).toISOString())})`).join('\n') : '(none)';
  const arch = (d.archive || []).length ? d.archive.map((x) => `- ${x.text}  (archived ${fmtDate(new Date(x.archivedAt).toISOString())})`).join('\n') : '(none)';
  return [`${p.name.toUpperCase()} - TASKS`, `Updated: ${fmtDate(now.toISOString())} ${two(now.getHours())}:${two(now.getMinutes())}`, '',
    'TO DO', list('todo'), '', 'IN PROGRESS', list('progress'), '', 'DONE', list('done'), '', 'DONE ARCHIVE', arch, '', 'TIMELINE', per, '', 'NOTES', notes, '', 'NOTES ARCHIVE', narch, ''].join('\n');
}
function syncTasks(p) {
  clearTimeout(taskTimers[p.id]);
  taskTimers[p.id] = setTimeout(async () => {
    try {
      const text = tasksText(p, state.pdata[p.id]);
      if (p.tasksFileId) await updateText(p.tasksFileId, text);
      else { p.tasksFileId = await createText(`${p.name} - Tasks.txt`, await projectFolder(p), text); await save(null); }
    } catch (err) { console.error(err); }
  }, 2000);
}
function normalizeTimes(d) {
  let changed = false;
  const now = Date.now();
  for (const t of d.tasks) {
    if (t.status === 'progress' && !t.startedAt) { t.startedAt = now; changed = true; }
    if (t.status === 'done') {
      if (!t.doneAt) { t.doneAt = now; changed = true; }
      if (!t.startedAt) { t.startedAt = t.doneAt; changed = true; }
    }
  }
  return changed;
}
function archiveOverflow(d) {
  for (;;) {
    const done = d.tasks.filter((x) => x.status === 'done');
    if (done.length <= 30) return;
    const oldest = done.reduce((o, x) => ((x.doneAt || 0) < (o.doneAt || 0) ? x : o), done[0]);
    d.tasks.splice(d.tasks.indexOf(oldest), 1);
    (d.archive ||= []).push({ id: oldest.id, text: oldest.text, doneAt: oldest.doneAt || null, archivedAt: Date.now() });
  }
}
async function newTask(p) {
  const r = await dialog({ title: 'New task', value: '', ok: 'Add' });
  if (!r?.value) return;
  state.pdata[p.id].tasks.push({ id: uid(), text: r.value, status: 'todo' });
  route(); save(p); syncTasks(p);
}
async function editTask(p, id) {
  const tasks = state.pdata[p.id].tasks;
  const t = tasks.find((x) => x.id === id);
  const r = await dialog({ title: 'Edit task', value: t.text, ok: 'Save', extra: 'Delete' });
  if (!r) return;
  if (r.action === 'extra') tasks.splice(tasks.indexOf(t), 1);
  else if (r.value) t.text = r.value;
  route(); save(p); syncTasks(p);
}
function moveTask(p, id, status, idx) {
  const d = state.pdata[p.id], tasks = d.tasks;
  const t = tasks.splice(tasks.findIndex((x) => x.id === id), 1)[0];
  const now = Date.now();
  if (status !== t.status) {
    if (status === 'todo') { delete t.startedAt; delete t.doneAt; }
    else if (status === 'progress') { if (t.status === 'todo') t.startedAt = now; else t.startedAt ||= now; delete t.doneAt; }
    else { t.startedAt ||= now; t.doneAt = now; }
  }
  t.status = status;
  const ref = tasks.filter((x) => x.status === status)[idx];
  ref ? tasks.splice(tasks.indexOf(ref), 0, t) : tasks.push(t);
  archiveOverflow(d);
  route(); save(p); syncTasks(p);
}

// Drag and drop: mouse drags right away, touch needs a short press (so scrolling still works)
document.addEventListener('touchmove', (e) => {
  if (document.body.classList.contains('dragging')) e.preventDefault();
}, { passive: false });

function initDrag(p) {
  const board = app.querySelector('.board');
  board.addEventListener('contextmenu', (e) => { if (e.target.closest('.task')) e.preventDefault(); });
  board.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.task');
    if (!card || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch';
    let x = sx, y = sy, drag = null, timer = null, scroller = null;

    const update = () => {
      if (!drag) return;
      drag.ghost.style.left = `${x - drag.offX}px`;
      drag.ghost.style.top = `${y - drag.offY}px`;
      const col = document.elementFromPoint(x, y)?.closest('.col-wrap')?.querySelector('.col');
      if (!col) return;
      const ref = [...col.querySelectorAll('.task:not([hidden])')].find((c) => {
        const b = c.getBoundingClientRect();
        return y < b.top + b.height / 2;
      });
      const target = ref || col.querySelector('.new-task');
      if (target) { if (drag.gap.nextSibling !== target) col.insertBefore(drag.gap, target); }
      else if (drag.gap.parentNode !== col || drag.gap.nextSibling) col.append(drag.gap);
    };
    const begin = () => {
      const r = card.getBoundingClientRect();
      drag = { offX: sx - r.left, offY: sy - r.top, ghost: card.cloneNode(true), gap: document.createElement('div') };
      drag.ghost.className = 'task ghost';
      drag.ghost.style.width = `${r.width}px`;
      drag.gap.className = 'task-gap';
      drag.gap.style.height = `${r.height}px`;
      document.body.append(drag.ghost);
      card.after(drag.gap);
      card.hidden = true;
      navigator.vibrate?.(12);
      document.body.classList.add('dragging');
      scroller = setInterval(() => { scrollBy(0, y < 90 ? -14 : y > innerHeight - 90 ? 14 : 0); update(); }, 16);
      update();
    };
    const cleanup = () => {
      clearTimeout(timer); clearInterval(scroller);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', finish);
      removeEventListener('pointercancel', finish);
      if (drag) {
        drag.ghost.remove(); drag.gap.remove(); card.hidden = false;
        document.body.classList.remove('dragging');
        drag = null;
      }
    };
    function move(ev) {
      x = ev.clientX; y = ev.clientY;
      if (drag) return update();
      if (Math.hypot(x - sx, y - sy) > 8) { if (touch) cleanup(); else { clearTimeout(timer); begin(); } }
    }
    function finish(ev) {
      if (!drag) {
        cleanup();
        if (ev.type === 'pointerup') editTask(p, card.dataset.id);
        return;
      }
      if (ev.type === 'pointerup' && Math.hypot(x - sx, y - sy) < 10) { cleanup(); editTask(p, card.dataset.id); return; }
      const col = drag.gap.closest('.col');
      const kids = col ? [...col.children] : [];
      const idx = kids.slice(0, kids.indexOf(drag.gap)).filter((c) => c.classList.contains('task')).length;
      const status = col?.dataset.status;
      cleanup();
      if (ev.type === 'pointercancel' || !status) route(); else moveTask(p, card.dataset.id, status, idx);
    }
    addEventListener('pointermove', move);
    addEventListener('pointerup', finish);
    addEventListener('pointercancel', finish);
    if (touch) timer = setTimeout(begin, 300);
  });
}

/* ---------- clicks ---------- */
const closeMenus = () => app.querySelectorAll('.menu,.tabmenu').forEach((m) => (m.hidden = true));
app.addEventListener('click', (e) => {
  if (!state.email || Date.now() - lastDrag < 400) return;
  const t = e.target;
  const kebab = t.closest('[data-kebab]');
  if (kebab) {
    const menu = kebab.closest('.mhead, .project-card, .item, .thumb').querySelector('.menu:not(.palette),.tabmenu');
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
    return;
  }
  const cb = t.closest('[data-colorbtn]');
  if (cb) {
    const pal = cb.parentElement.querySelector('.palette');
    const wasHidden = pal.hidden;
    closeMenus();
    pal.hidden = !wasHidden;
    return;
  }
  if (t.closest('.palette') && t.closest('input')) return;
  const act = t.closest('[data-act]');
  const pick = t.closest('[data-pick]'), addImg = t.closest('[data-addimg]');
  const pcard = t.closest('.project-card');
  closeMenus();
  if (pick) return setProjectColor(state.projects.find((x) => x.id === pcard.dataset.id), pick.dataset.pick);
  if (addImg) return pickImage(state.projects.find((x) => x.id === pcard.dataset.id));
  if (t.closest('.menu') && !act) return;
  const ctx = t.closest('[data-id]');
  const pid = (location.hash.match(/^#\/project\/([^/]+)/) || [])[1];
  const proj = state.projects.find((x) => x.id === pid);

  if (act && ctx?.classList.contains('project-card')) {
    const p = state.projects.find((x) => x.id === ctx.dataset.id);
    return { rename: renameProject, download: downloadProject, delete: deleteProject }[act.dataset.act](p);
  }
  if (act && ctx?.classList.contains('item')) return itemAction(proj, ctx.dataset.kind, ctx.dataset.id, act.dataset.act);
  const th = t.closest('.thumb');
  if (act && th) return storageAction(proj, th, act.dataset.act);
  const nw = t.closest('[data-new]')?.dataset.new;
  if (nw === 'project') return createProject();
  if (nw === 'tasks') return newTask(proj);
  if (nw === 'docs' || nw === 'data') return newItem(proj, nw);
  if (nw === 'storage') return addStorage(proj);
  if (t.closest('[data-addnote]')) return addNote(proj);
  if (t.closest('[data-finish]')) return editFinish(proj);
  if (th) { if (th.dataset.link) window.open(th.dataset.link, '_blank'); return; }
  if (ctx?.classList.contains('item')) { location.hash = `#/project/${pid}/${ctx.dataset.kind}/${ctx.dataset.id}`; return; }
  if (ctx?.classList.contains('project-card')) location.hash = `#/project/${ctx.dataset.id}`;
});
app.addEventListener('change', (e) => {
  const input = e.target.closest?.('[data-cardcolor]');
  if (input) setProjectColor(state.projects.find((x) => x.id === input.closest('.project-card').dataset.id), input.value);
});
/* ---------- sticky notes (Overview): click to edit, drag to reorder, right-click for Archive / Delete ---------- */
let lastTouchAt = 0;
let noteMenu = null;
const NOTE_MENU = [['archive', 'Archive', ICON.archive], ['delete', 'Delete', ICON.x, 'danger']];
const curProject = () => state.projects.find((x) => x.id === (location.hash.match(/^#\/project\/([^/]+)/) || [])[1]);

async function addNote(p) {
  const id = uid();
  state.pdata[p.id].notes.push({ id, text: '' });
  await route();
  const el = app.querySelector(`.note[data-nid="${id}"]`);
  if (el) startNoteEdit(el);
}
function startNoteEdit(el) {
  const p = curProject(), d = p && state.pdata[p.id], n = d?.notes.find((x) => x.id === el.dataset.nid);
  if (!n || el.classList.contains('editing')) return;
  const before = n.text;
  el.contentEditable = 'plaintext-only';
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.classList.add('editing');
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el); r.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges(); sel.addRange(r);
  let cancelled = false;
  const finish = () => {
    el.removeEventListener('blur', finish); el.removeEventListener('keydown', onKey);
    el.contentEditable = 'false'; el.classList.remove('editing');
    const text = cancelled ? before : el.innerText.replace(/\s+$/, '');
    if (!text) {
      if (!before) { d.notes.splice(d.notes.indexOf(n), 1); route(); } else el.textContent = before; // an empty new note is dropped
      return;
    }
    el.textContent = text;
    if (text !== before) { n.text = text; save(p); syncTasks(p); }
  };
  const onKey = (e) => { if (e.key === 'Escape') { cancelled = true; el.blur(); } };
  el.addEventListener('blur', finish);
  el.addEventListener('keydown', onKey);
}
const closeNoteMenu = () => { noteMenu?.remove(); noteMenu = null; };
function openNoteMenu(id, x, y) {
  closeNoteMenu();
  const t = document.createElement('template');
  t.innerHTML = menuHtml('small nmenu', NOTE_MENU).trim();
  const m = t.content.firstElementChild;
  m.hidden = false;
  m.style.left = `${Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 240))}px`;
  m.style.top = `${Math.max(8, Math.min(y, innerHeight - 160))}px`;
  document.body.append(m);
  noteMenu = m;
  m.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    closeNoteMenu();
    const p = curProject(), d = state.pdata[p.id], i = d.notes.findIndex((n) => n.id === id);
    if (i < 0) return;
    const [n] = d.notes.splice(i, 1);
    if (act === 'archive') (d.notesArchive ||= []).push({ id: n.id, text: n.text, archivedAt: Date.now() });
    route(); save(p); syncTasks(p);
  });
  const off = (e) => { if (!m.contains(e.target)) { closeNoteMenu(); document.removeEventListener('pointerdown', off, true); } };
  document.addEventListener('pointerdown', off, true);
}
app.addEventListener('contextmenu', (e) => {
  const note = e.target.closest('.note');
  if (!note || note.classList.contains('editing')) return;
  e.preventDefault();
  if (Date.now() - lastTouchAt < 2500) return; // on a phone press-and-hold is handled below
  openNoteMenu(note.dataset.nid, e.clientX, e.clientY);
});
app.addEventListener('pointerdown', (e) => {
  const note = e.target.closest('.note'), box = note?.parentElement;
  if (!note || !box?.classList.contains('notes') || note.classList.contains('editing')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch', t0 = Date.now();
  if (touch) lastTouchAt = t0;
  let x = sx, y = sy, drag = null, timer = null, scroller = null;

  const update = () => {
    if (!drag) return;
    drag.ghost.style.left = `${x - drag.ox}px`;
    drag.ghost.style.top = `${y - drag.oy}px`;
    const over = document.elementFromPoint(x, y)?.closest('.note');
    if (!over || over === drag.gap || over.parentElement !== box) return;
    const r = over.getBoundingClientRect(), single = box.clientWidth < r.width * 1.6; // one column on a phone
    const before = single ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
    const ref = before ? over : over.nextElementSibling;
    if (ref !== drag.gap && drag.gap.nextElementSibling !== ref) box.insertBefore(drag.gap, ref);
  };
  const begin = () => {
    const r = note.getBoundingClientRect();
    drag = { ox: sx - r.left, oy: sy - r.top, ghost: note.cloneNode(true), gap: document.createElement('div') };
    drag.ghost.classList.add('ghost');
    drag.ghost.style.width = `${r.width}px`;
    drag.gap.className = 'note-gap';
    drag.gap.style.cssText = `width:${r.width}px;height:${r.height}px`;
    document.body.append(drag.ghost);
    note.after(drag.gap);
    note.hidden = true;
    navigator.vibrate?.(12);
    document.body.classList.add('dragging');
    scroller = setInterval(() => { scrollBy(0, y < 90 ? -14 : y > innerHeight - 90 ? 14 : 0); update(); }, 16);
    update();
  };
  const cleanup = () => {
    clearTimeout(timer); clearInterval(scroller);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', finish);
    removeEventListener('pointercancel', finish);
    if (drag) {
      drag.ghost.remove(); drag.gap.remove(); note.hidden = false;
      document.body.classList.remove('dragging');
      drag = null;
    }
  };
  function move(ev) {
    x = ev.clientX; y = ev.clientY;
    if (drag) return update();
    if (Math.hypot(x - sx, y - sy) > 8) { if (touch) cleanup(); else { clearTimeout(timer); begin(); } }
  }
  function finish(ev) {
    if (!drag) { cleanup(); if (ev.type === 'pointerup') startNoteEdit(note); return; } // a plain click edits the note
    const ids = [...box.children].map((c) => (c === drag.gap ? note.dataset.nid : c.classList.contains('note') && !c.hidden ? c.dataset.nid : null)).filter(Boolean);
    const moved = Math.hypot(x - sx, y - sy) >= 10, held = Date.now() - t0;
    cleanup();
    lastDrag = Date.now();
    if (ev.type === 'pointercancel') return route();
    if (!moved) { if (touch && held > 650) openNoteMenu(note.dataset.nid, x, y); else startNoteEdit(note); return; }
    const p = curProject(), d = state.pdata[p.id];
    if (ids.length === d.notes.length) { d.notes = ids.map((id) => d.notes.find((n) => n.id === id)); save(p); syncTasks(p); }
    route();
  }
  addEventListener('pointermove', move);
  addEventListener('pointerup', finish);
  addEventListener('pointercancel', finish);
  if (touch) timer = setTimeout(begin, 300);
});

/* ---------- reorder projects by dragging (mouse: drag; phone: press and hold) ---------- */
app.addEventListener('contextmenu', (e) => { if (e.target.closest('.project-card')) e.preventDefault(); });
app.addEventListener('pointerdown', (e) => {
  const card = e.target.closest('.project-card'), grid = card?.parentElement;
  if (!card || !grid?.classList.contains('card-grid') || e.target.closest('button, .menu, input, label')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const sx = e.clientX, sy = e.clientY, touch = e.pointerType === 'touch';
  let x = sx, y = sy, drag = null, timer = null, scroller = null;

  const update = () => {
    if (!drag) return;
    drag.ghost.style.left = `${x - drag.ox}px`;
    drag.ghost.style.top = `${y - drag.oy}px`;
    // the target is the slot (position of the original layout) nearest to the pointer, so moving the gap never changes the answer
    const px = x + scrollX, py = y + scrollY;
    let t = 0, bd = Infinity;
    drag.slots.forEach((s, k) => { const dd = Math.hypot(px - s.cx, py - s.cy); if (dd < bd) { bd = dd; t = k; } });
    const ref = [...grid.querySelectorAll('.project-card:not([hidden])')][t] || grid.querySelector('.new-card');
    if (drag.gap.nextElementSibling !== ref) grid.insertBefore(drag.gap, ref);
  };
  const begin = () => {
    const r = card.getBoundingClientRect();
    const slots = [...grid.querySelectorAll('.project-card')].map((c) => {
      const b = c.getBoundingClientRect();
      return { cx: b.left + b.width / 2 + scrollX, cy: b.top + b.height / 2 + scrollY };
    });
    drag = { ox: sx - r.left, oy: sy - r.top, ghost: card.cloneNode(true), gap: document.createElement('div'), slots };
    drag.ghost.classList.add('ghost');
    drag.ghost.removeAttribute('data-id');
    drag.ghost.style.width = `${r.width}px`;
    drag.ghost.style.height = `${r.height}px`;
    drag.gap.className = 'card-gap';
    drag.gap.style.cssText = `width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(card).borderTopLeftRadius}`;
    document.body.append(drag.ghost);
    card.after(drag.gap);
    card.hidden = true;
    navigator.vibrate?.(12);
    document.body.classList.add('dragging');
    scroller = setInterval(() => { scrollBy(0, y < 90 ? -14 : y > innerHeight - 90 ? 14 : 0); update(); }, 16);
    update();
  };
  const cleanup = () => {
    clearTimeout(timer); clearInterval(scroller);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', finish);
    removeEventListener('pointercancel', finish);
    if (drag) {
      drag.ghost.remove(); drag.gap.remove(); card.hidden = false;
      document.body.classList.remove('dragging');
      drag = null;
    }
  };
  function move(ev) {
    x = ev.clientX; y = ev.clientY;
    if (drag) return update();
    if (Math.hypot(x - sx, y - sy) > 8) { if (touch) cleanup(); else { clearTimeout(timer); begin(); } }
  }
  function finish(ev) {
    if (!drag) { cleanup(); return; } // a plain click: the click handler opens the project
    const ids = [...grid.children].map((c) => (c === drag.gap ? card.dataset.id : c.classList.contains('project-card') && !c.hidden ? c.dataset.id : null)).filter(Boolean);
    const moved = Math.hypot(x - sx, y - sy) >= 10;
    cleanup();
    lastDrag = Date.now();
    if (ev.type === 'pointercancel') return renderProjects();
    if (!moved) { location.hash = `#/project/${card.dataset.id}`; return; }
    if (ids.length === state.projects.length) state.projects = ids.map((id) => state.projects.find((p) => p.id === id));
    renderProjects();
    save(null);
  }
  addEventListener('pointermove', move);
  addEventListener('pointerup', finish);
  addEventListener('pointercancel', finish);
  if (touch) timer = setTimeout(begin, 300);
});

app.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList.contains('project-card')) location.hash = `#/project/${e.target.dataset.id}`;
});

/* ---------- router ---------- */
async function route() {
  if (active) { const old = active; active = null; await old.flush(); old.destroy(); }
  if (!state.email) return renderSignIn();
  const m = location.hash.match(/^#\/project\/([^/]+)(?:\/(\w+))?(?:\/([\w-]+))?$/);
  if (!m) return renderProjects();
  const p = state.projects.find((x) => x.id === m[1]);
  if (!p) { location.hash = ''; return; }
  try {
    state.pdata[p.id] ||= { ...blank(), ...(await readJson(`p-${p.id}.json`, blank())) };
  } catch (err) {
    console.error(err);
    return toSignIn('Could not load the project. Please sign in again.');
  }
  const view = m[2] === 'timeline' ? 'timeline' : null;
  const tab = view ? 'tasks' : TABS.some((t) => t[0] === m[2]) ? m[2] : 'overview';
  const item = (tab === 'docs' || tab === 'data') && m[3] ? state.pdata[p.id][tab].find((x) => x.id === m[3]) : null;
  if (item && !item.fileId) {
    try { await ensureFile(p, tab, item); } catch (err) { console.error(err); await fileError(); location.hash = `#/project/${p.id}/${tab}`; return; }
  }
  if (view && normalizeTimes(state.pdata[p.id])) save(p);
  renderProject(p, tab, item, view);
}
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
