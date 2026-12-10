import { getToken } from './auth.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const ids = {}; // file name -> Drive file id

export async function authFetch(url, options = {}) {
  const token = await getToken();
  const res = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
  return res;
}

async function findId(name) {
  if (ids[name]) return ids[name];
  const q = encodeURIComponent(`name='${name}' and trashed=false`);
  const res = await authFetch(`${API}/files?spaces=appDataFolder&q=${q}&fields=files(id)`);
  const file = (await res.json()).files?.[0];
  if (file) ids[name] = file.id;
  return file?.id || null;
}

export async function readJson(name, fallback) {
  const id = await findId(name);
  if (!id) return fallback;
  return (await authFetch(`${API}/files/${id}?alt=media`)).json();
}

async function doWrite(name, data) {
  const body = JSON.stringify(data);
  const id = await findId(name);
  if (id) {
    await authFetch(`${UPLOAD}/files/${id}?uploadType=media`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body,
    });
    return;
  }
  const b = 'eaaao_boundary';
  const meta = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
  const res = await authFetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`,
  });
  ids[name] = (await res.json()).id;
}

// Writes run one after another so a file is never created twice
let queue = Promise.resolve();
export function writeJson(name, data) {
  const run = () => doWrite(name, data);
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

export async function deleteFile(name) {
  const id = await findId(name);
  if (!id) return;
  await authFetch(`${API}/files/${id}`, { method: 'DELETE' });
  delete ids[name];
}
