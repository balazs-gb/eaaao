import { signIn } from './auth.js';
import { readJson, writeJson } from './drive.js';

const app = document.getElementById('app');
const FILE = 'projects.json';
const state = { email: null, projects: [] };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}.`;
};

/* ---------- Sign in ---------- */
function renderSignIn(msg = '') {
  app.innerHTML = `
    <section class="screen signin">
      <div class="brand">
        <h1 class="logo">EAAAO</h1>
        <p class="tagline">Everything Anywhere All At Once</p>
      </div>
      <div class="signin-actions">
        <button class="btn-primary" id="signin" type="button">Sign in</button>
        <p class="form-error" role="alert">${esc(msg)}</p>
      </div>
    </section>`;
  document.getElementById('signin').addEventListener('click', onSignIn);
}

async function onSignIn(e) {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  try {
    state.email = await signIn();
    const data = await readJson(FILE, { version: 1, projects: [] });
    state.projects = data.projects || [];
    route();
  } catch (err) {
    console.error(err);
    state.email = null;
    const m = err.message || '';
    renderSignIn(
      m === 'not_allowed' ? 'This Google account does not have access.'
      : m.includes('popup_closed') ? 'Sign-in was cancelled.'
      : m.includes('popup_failed') ? 'The sign-in popup was blocked. Allow popups for this site.'
      : 'Sign-in failed. Check the browser console for details.');
  }
}

/* ---------- Projects ---------- */
function renderProjects() {
  const cards = state.projects.map((p) => `
    <article class="card project-card" data-id="${p.id}" tabindex="0" role="link">
      <h2 class="card-title">${esc(p.name)}</h2>
      <button class="kebab" type="button" aria-label="Project options" data-kebab>
        <svg viewBox="0 0 10 38" aria-hidden="true"><circle cx="5" cy="5" r="5"/><circle cx="5" cy="19" r="5"/><circle cx="5" cy="33" r="5"/></svg>
      </button>
      <div class="menu" hidden>
        <button class="menu-item" type="button" data-act="rename">Rename</button>
        <button class="menu-item danger" type="button" data-act="delete">Delete</button>
      </div>
      <p class="card-meta">Last modified: ${fmtDate(p.modified)}</p>
    </article>`).join('');
  app.innerHTML = `
    <section class="screen projects">
      <h1 class="page-title">PROJECTS</h1>
      <div class="card-grid">
        ${cards}
        <button class="card new-card" type="button" data-new><span class="card-title">New project</span></button>
      </div>
    </section>`;
}

async function persist() {
  try {
    await writeJson(FILE, { version: 1, projects: state.projects });
  } catch (err) {
    console.error(err);
    alert('Could not save to Google Drive. Please sign in again and retry.');
    state.email = null;
    renderSignIn('Session expired. Please sign in again.');
  }
}

function createProject() {
  const name = prompt('Project name');
  if (!name?.trim()) return;
  const now = new Date().toISOString();
  state.projects.push({ id: crypto.randomUUID(), name: name.trim(), created: now, modified: now });
  renderProjects();
  persist();
}

function renameProject(p) {
  const name = prompt('Rename project', p.name);
  if (!name?.trim() || name.trim() === p.name) return;
  p.name = name.trim();
  p.modified = new Date().toISOString();
  renderProjects();
  persist();
}

function deleteProject(p) {
  if (!confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
  state.projects = state.projects.filter((x) => x.id !== p.id);
  renderProjects();
  persist();
}

app.addEventListener('click', (e) => {
  if (!state.email) return;
  const closeMenus = () => app.querySelectorAll('.menu').forEach((m) => (m.hidden = true));
  const card = e.target.closest('.project-card');
  if (e.target.closest('[data-new]')) return createProject();
  if (!card) return closeMenus();
  const p = state.projects.find((x) => x.id === card.dataset.id);
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (e.target.closest('[data-kebab]')) {
    const menu = card.querySelector('.menu');
    const wasHidden = menu.hidden;
    closeMenus();
    menu.hidden = !wasHidden;
  } else if (act === 'rename') renameProject(p);
  else if (act === 'delete') deleteProject(p);
  else location.hash = `#/project/${p.id}`;
});

app.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList.contains('project-card')) {
    location.hash = `#/project/${e.target.dataset.id}`;
  }
});

/* ---------- Project page (tabs come next) ---------- */
function renderProject(id) {
  const p = state.projects.find((x) => x.id === id);
  if (!p) { location.hash = ''; return; }
  app.innerHTML = `
    <section class="screen project">
      <button class="back" type="button">← Projects</button>
      <h1 class="page-title">${esc(p.name)}</h1>
      <p class="placeholder">Overview, Tasks, Documentation, Data and Storage tabs go here.</p>
    </section>`;
  app.querySelector('.back').addEventListener('click', () => { location.hash = ''; });
}

/* ---------- Router ---------- */
function route() {
  if (!state.email) return renderSignIn();
  const m = location.hash.match(/^#\/project\/(.+)$/);
  m ? renderProject(m[1]) : renderProjects();
}
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js'));
}
