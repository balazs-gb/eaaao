import { signIn } from './auth.js';
import { readJson, writeJson, deleteFile } from './drive.js';
import { mountDoc, mountSheet } from './editors.js';
import { createFolder, createDoc, createSheet, loadDoc, saveDoc, loadSheet, saveSheet, renameFile, trashFile } from './google.js';

const app = document.getElementById('app');
const FILE = 'projects.json';
const state = { email: null, root: null, projects: [], pdata: {} };
let active = null; // the open document / data editor
document.addEventListener('visibilitychange', () => { if (document.hidden) active?.flush(); });
const TABS = [['overview', 'Overview'], ['tasks', 'Tasks'], ['docs', 'Documentation'], ['data', 'Data'], ['storage', 'Storage']];
const COLS = [['todo', 'To Do'], ['progress', 'In Progress'], ['done', 'Done']];
const blank = () => ({ tasks: [], docs: [], data: [], finish: '' });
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
};
const DOTS = '<svg class="dots" viewBox="0 0 10 38" aria-hidden="true"><circle cx="5" cy="5" r="5"/><circle cx="5" cy="19" r="5"/><circle cx="5" cy="33" r="5"/></svg>';
const menuHtml = (cls, items) => `<div class="menu ${cls}" hidden>${items.map(([a, l, i, c]) =>
  `<button class="menu-item ${c || ''}" type="button" data-act="${a}"><span>${l}</span>${i}</button>`).join('')}</div>`;
const PROJECT_MENU = [['rename', 'Rename', ICON.edit], ['download', 'Download', ICON.down], ['delete', 'Delete', ICON.x, 'danger']];
const ITEM_MENU = [['rename', 'Rename', ICON.edit], ['delete', 'Delete', ICON.x, 'danger']];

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
  const cards = state.projects.map((p) => `
    <article class="card project-card" data-id="${p.id}" tabindex="0" role="link">
      <h2 class="card-title">${esc(p.name)}</h2>
      <button class="kebab" type="button" aria-label="Project options" data-kebab>${DOTS}</button>
      ${menuHtml('', PROJECT_MENU)}
      <p class="card-meta">Last modified: ${fmtDate(p.modified)}</p>
    </article>`).join('');
  app.innerHTML = `<section class="screen projects"><h1 class="page-title">PROJECTS</h1>
    <div class="card-grid">${cards}<button class="card new-card" type="button" data-new="project"><span class="card-title">New project</span></button></div></section>`;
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
  const data = state.pdata[p.id] ?? await readJson(`p-${p.id}.json`, blank());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ project: p, data }, null, 2)], { type: 'application/json' }));
  a.download = `${p.name.replace(/[^\w-]+/g, '_')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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
    <button class="kebab-i" type="button" aria-label="Options" data-kebab>${DOTS}</button>${menuHtml('small', ITEM_MENU)}</div>`).join('')}</div>`;

const BODY = {
  overview: (p, d) => `<h1 class="ov-title">${esc(p.name)}</h1>
    <div class="dates"><span>Start Date: ${fmtDate(p.created)}</span>
    <button class="date-btn" type="button" data-finish>Projected Finish Date: ${esc(d.finish || 'not set')}</button></div>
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

function renderProject(p, tab, item = null) {
  const d = state.pdata[p.id];
  const link = (k, l, cls) => `<a class="${cls}${k === tab ? ' active' : ''}" href="#/project/${p.id}/${k}">${l}</a>`;
  app.innerHTML = `<section class="screen project" data-tab="${tab}">
    <header class="phead">
      <a class="back-d" href="#">${ICON.arrow}PROJECTS</a>
      <nav class="tabs">${TABS.map(([k, l]) => link(k, l, 'tab')).join('')}</nav>
      <div class="mhead">
        <div class="mtop"><a class="back-m" href="${tab === 'overview' ? '#' : `#/project/${p.id}/overview`}" aria-label="Back">${ICON.arrow}</a><span class="mname">${esc(p.name)}</span></div>
        <div class="mbar"><h1 class="mtitle">${TABS.find((t) => t[0] === tab)[1].toUpperCase()}</h1>
        <button class="kebab-m" type="button" aria-label="Menu" data-kebab>${DOTS}</button></div>
        <div class="tabmenu" hidden>${TABS.map(([k, l]) => link(k, l, 'mi')).join('')}</div>
      </div></header>
    <div class="tab-body">${item ? '<div class="editor"></div>' : (tab === 'overview' ? '' : `<h1 class="ov-title">${esc(p.name)}</h1>`) + BODY[tab](p, d)}</div></section>`;
  if (tab === 'tasks') initDrag(p);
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
async function editFinish(p) {
  const d = state.pdata[p.id];
  const r = await dialog({ title: 'Projected finish date', message: 'Format: 2027.03.01.', value: d.finish, ok: 'Save' });
  if (!r) return;
  d.finish = r.value;
  route(); save(p);
}

/* ---------- tasks ---------- */
async function newTask(p) {
  const r = await dialog({ title: 'New task', value: '', ok: 'Add' });
  if (!r?.value) return;
  state.pdata[p.id].tasks.push({ id: uid(), text: r.value, status: 'todo' });
  route(); save(p);
}
async function editTask(p, id) {
  const tasks = state.pdata[p.id].tasks;
  const t = tasks.find((x) => x.id === id);
  const r = await dialog({ title: 'Edit task', value: t.text, ok: 'Save', extra: 'Delete' });
  if (!r) return;
  if (r.action === 'extra') tasks.splice(tasks.indexOf(t), 1);
  else if (r.value) t.text = r.value;
  route(); save(p);
}
function moveTask(p, id, status, idx) {
  const tasks = state.pdata[p.id].tasks;
  const t = tasks.splice(tasks.findIndex((x) => x.id === id), 1)[0];
  t.status = status;
  const ref = tasks.filter((x) => x.status === status)[idx];
  ref ? tasks.splice(tasks.indexOf(ref), 0, t) : tasks.push(t);
  route(); save(p);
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
  if (!state.email) return;
  const t = e.target;
  const kebab = t.closest('[data-kebab]');
  if (kebab) {
    const menu = kebab.closest('.mhead, .project-card, .item').querySelector('.menu,.tabmenu');
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
    return;
  }
  const act = t.closest('[data-act]');
  closeMenus();
  if (t.closest('.menu') && !act) return;
  const ctx = t.closest('[data-id]');
  const pid = (location.hash.match(/^#\/project\/([^/]+)/) || [])[1];
  const proj = state.projects.find((x) => x.id === pid);

  if (act && ctx?.classList.contains('project-card')) {
    const p = state.projects.find((x) => x.id === ctx.dataset.id);
    return { rename: renameProject, download: downloadProject, delete: deleteProject }[act.dataset.act](p);
  }
  if (act && ctx?.classList.contains('item')) return itemAction(proj, ctx.dataset.kind, ctx.dataset.id, act.dataset.act);
  const nw = t.closest('[data-new]')?.dataset.new;
  if (nw === 'project') return createProject();
  if (nw === 'tasks') return newTask(proj);
  if (nw === 'docs' || nw === 'data') return newItem(proj, nw);
  if (nw === 'storage') return dialog({ title: 'Storage', message: 'File uploads are coming in the next step.' });
  if (t.closest('[data-finish]')) return editFinish(proj);
  if (ctx?.classList.contains('item')) { location.hash = `#/project/${pid}/${ctx.dataset.kind}/${ctx.dataset.id}`; return; }
  if (ctx?.classList.contains('project-card')) location.hash = `#/project/${ctx.dataset.id}`;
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
  const tab = TABS.some((t) => t[0] === m[2]) ? m[2] : 'overview';
  const item = (tab === 'docs' || tab === 'data') && m[3] ? state.pdata[p.id][tab].find((x) => x.id === m[3]) : null;
  if (item && !item.fileId) {
    try { await ensureFile(p, tab, item); } catch (err) { console.error(err); await fileError(); location.hash = `#/project/${p.id}/${tab}`; return; }
  }
  renderProject(p, tab, item);
}
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
