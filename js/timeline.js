// Timeline (gantt-style) view of In Progress / Done tasks plus custom periods.
const DAY = 864e5;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const dn = (ms) => { const d = new Date(ms); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY; };
const parts = (n) => { const d = new Date(n * DAY); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: (d.getUTCDay() + 6) % 7 }; };
const short = (n) => { const p = parts(n); return `${MON[p.m]} ${p.d}`; };
export const ymd = (n) => { const p = parts(n); return `${p.y}.${String(p.m + 1).padStart(2, '0')}.${String(p.d).padStart(2, '0')}.`; };

function parseMD(txt) {
  const m = /^\s*(\d{1,2})\s*[.\-/ ]\s*(\d{1,2})\.?\s*$/.exec(txt);
  return m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31 ? { m: +m[1] - 1, d: +m[2] } : null;
}
const makeDay = (y, md) => { const t = Date.UTC(y, md.m, md.d); return new Date(t).getUTCMonth() === md.m ? t / DAY : null; };
// start date: the year that puts the date closest to today (so "02. 10." in December means next February)
function parseStart(txt) {
  const md = parseMD(txt), today = dn(Date.now()), y = new Date().getFullYear();
  if (!md) return null;
  let best = null;
  for (const yy of [y - 1, y, y + 1]) {
    const n = makeDay(yy, md);
    if (n != null && (best == null || Math.abs(n - today) < Math.abs(best - today))) best = n;
  }
  return best;
}
// end date: the first matching date on or after the start
function parseEnd(txt, s) {
  const md = parseMD(txt);
  if (!md || s == null) return null;
  for (let yy = parts(s).y; yy <= parts(s).y + 2; yy++) { const n = makeDay(yy, md); if (n != null && n >= s) return n; }
  return null;
}

let zoomV = 66; // 0 = zoomed out, 100 = zoomed in
export const getZoom = () => zoomV;
export const zoomHtml = () => `<div class="zoom"><div class="zl"><span>-</span><span>+</span></div><input class="tl-zoom" type="range" min="0" max="100" value="${zoomV}" aria-label="Zoom"></div>`;

function entries(d) {
  const today = dn(Date.now()), out = [];
  for (const t of d.tasks) {
    if (t.status === 'done') {
      const e = dn(t.doneAt ?? t.startedAt ?? Date.now());
      out.push({ id: t.id, name: t.text, s: Math.min(dn(t.startedAt ?? t.doneAt ?? Date.now()), e), e, kind: 'done' });
    } else if (t.status === 'progress') out.push({ id: t.id, name: t.text, s: Math.min(dn(t.startedAt ?? Date.now()), today), e: today, kind: 'progress' });
  }
  for (const p of d.periods || []) out.push({ id: p.id, name: p.name, s: p.s, e: p.e, kind: 'custom' });
  const rank = { custom: 0, done: 1, progress: 2 }; // custom periods on top
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.s - b.s);
}

export function mountTimeline(root, app, d, hooks) {
  root.innerHTML = `<form class="tl-add" autocomplete="off">
    <label class="g">Add new to the timeline: <input name="n" placeholder="Name"></label>
    <label class="g">Start: <input class="md" name="s" placeholder="mm. dd." inputmode="none"></label>
    <label class="g">End: <input class="md" name="e" placeholder="mm. dd." inputmode="none"></label>
    <button type="submit">Let’s gooo</button></form><div class="cal" hidden></div>
    <div class="tl"><div class="tl-ruler"><div class="tl-ruler-in"></div></div><div class="tl-scroll"><div class="tl-panel"></div></div></div>`;
  const tl = root.querySelector('.tl'), ruler = root.querySelector('.tl-ruler'), rulerIn = root.querySelector('.tl-ruler-in');
  const scroll = root.querySelector('.tl-scroll'), panel = root.querySelector('.tl-panel');
  const list = entries(d), today = dn(Date.now());
  let rs = Math.min(today - 7, ...list.map((x) => x.s)) - 2;
  rs -= parts(rs).wd; // start on a Monday
  const unit = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
  let dw = 0, days = 0;

  function draw() {
    const centerDay = dw ? rs + (scroll.scrollLeft + scroll.clientWidth / 2) / (dw * unit()) : null;
    dw = 1.2 * Math.pow(8 / 1.2, zoomV / 100);
    tl.style.setProperty('--dw', `${dw}rem`);
    // always show plenty of future: at least 90 days, and enough to fill the screen when zoomed out
    let re = Math.max(today + 90, ...list.map((x) => x.e + 30), rs + Math.ceil(scroll.clientWidth / (dw * unit())) + 14);
    re += 6 - parts(re).wd; // end on a Sunday
    days = re - rs + 1;
    const step = dw >= 3.2 ? 1 : dw >= 1.8 ? 2 : 7;
    // month names: week starts and the 1st of each month, without overlapping each other
    const minGap = Math.ceil(3.8 / dw), labels = [];
    for (let i = 0; i < days; i++) {
      const p = parts(rs + i);
      const prio = p.d === 1 ? 2 : p.wd === 0 ? 1 : 0;
      if (!prio) continue;
      const last = labels[labels.length - 1];
      if (!last || i - last.i >= minGap) labels.push({ i, m: p.m, prio });
      else if (prio > last.prio) labels[labels.length - 1] = { i, m: p.m, prio };
    }
    let r = labels.map((l) => `<span class="rm" style="left:calc(var(--dw) * ${l.i})">${MON[l.m]}</span>`).join('');
    for (let i = 0; i < days; i++) {
      const p = parts(rs + i);
      if (step === 1 || (step === 2 && i % 2 === 0) || (step === 7 && p.wd === 0)) r += `<span class="rd" style="left:calc(var(--dw) * ${i})">${p.d}</span>`;
    }
    rulerIn.innerHTML = r;
    rulerIn.style.width = panel.style.width = `calc(var(--dw) * ${days})`;
    panel.style.height = `${Math.max(70, 4.2 + list.length * 8.9)}rem`;
    panel.innerHTML = list.map((x, i) => {
      const w = x.kind === 'progress' ? x.e - x.s + 0.5 : x.e - x.s + 1;
      const label = x.kind === 'progress' || x.s === x.e ? short(x.s) : `${short(x.s)} - ${short(x.e)}`;
      return `<div class="tl-bar ${x.kind}" data-id="${x.id}" title="${esc(x.name)}" style="left:calc(var(--dw) * ${x.s - rs});width:calc(var(--dw) * ${w});top:${1.2 + i * 8.9}rem">
        <div class="tl-name">${esc(x.name)}</div><div class="tl-date">${label}</div></div>`;
    }).join('') + `<div class="tl-today" style="left:calc(var(--dw) * ${today - rs + 0.5} - 0.55rem)"></div>`;
    scroll.scrollLeft = centerDay == null
      ? Math.max(0, (today - rs + 0.5) * dw * unit() - 0.78 * scroll.clientWidth)
      : Math.max(0, (centerDay - rs) * dw * unit() - scroll.clientWidth / 2);
    ruler.scrollLeft = scroll.scrollLeft;
  }
  scroll.addEventListener('scroll', () => { ruler.scrollLeft = scroll.scrollLeft; });
  app.querySelector('.tl-zoom')?.addEventListener('input', (e) => { zoomV = Number(e.target.value); draw(); });
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('.tl-bar.custom');
    if (b) hooks.editPeriod(b.dataset.id);
  });
  // ---- calendar drop-down for the Start / End fields
  const form = root.querySelector('.tl-add'), cal = root.querySelector('.cal');
  const pad = (n) => String(n).padStart(2, '0');
  let calFor = null, view = null;
  function renderCal() {
    const first = Date.UTC(view.y, view.m, 1) / DAY, lead = parts(first).wd;
    const len = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    const chosen = calFor.dataset.day ? Number(calFor.dataset.day) : null;
    let cells = '<span></span>'.repeat(lead);
    for (let i = 0; i < len; i++) {
      const n = first + i;
      cells += `<button type="button" class="cd${n === today ? ' today' : ''}${n === chosen ? ' sel' : ''}" data-day="${n}">${i + 1}</button>`;
    }
    cal.innerHTML = `<div class="ch"><button type="button" data-nav="-1" aria-label="Previous month">‹</button><b>${MON[view.m]} ${view.y}</b><button type="button" data-nav="1" aria-label="Next month">›</button></div>
      <div class="cw">${'MTWTFSS'.split('').map((x) => `<span>${x}</span>`).join('')}</div><div class="cg">${cells}</div>`;
  }
  function showCal(input) {
    calFor = input;
    const start = form.elements.s.dataset.day;
    const p = parts(input.dataset.day ? Number(input.dataset.day) : input.name === 'e' && start ? Number(start) : today);
    view = { y: p.y, m: p.m };
    renderCal();
    cal.hidden = false;
    const r = input.getBoundingClientRect();
    cal.style.left = `${Math.max(8, Math.min(r.left, innerWidth - cal.offsetWidth - 8))}px`;
    cal.style.top = `${r.bottom + 6}px`;
  }
  form.addEventListener('focusin', (e) => { if (e.target.classList.contains('md')) showCal(e.target); });
  form.addEventListener('click', (e) => { if (e.target.classList.contains('md') && cal.hidden) showCal(e.target); });
  form.addEventListener('input', (e) => { if (e.target.classList.contains('md')) delete e.target.dataset.day; });
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') cal.hidden = true; });
  cal.addEventListener('mousedown', (e) => e.preventDefault()); // keep the field focused
  cal.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]'), day = e.target.closest('[data-day]');
    if (nav) {
      view.m += Number(nav.dataset.nav);
      if (view.m < 0) { view.m = 11; view.y--; } else if (view.m > 11) { view.m = 0; view.y++; }
      renderCal();
    } else if (day) {
      const n = Number(day.dataset.day), p = parts(n);
      calFor.dataset.day = n;
      calFor.value = `${pad(p.m + 1)}. ${pad(p.d)}.`;
      cal.hidden = true;
    }
  });
  const outside = (e) => {
    if (!root.isConnected) return document.removeEventListener('pointerdown', outside);
    if (!cal.contains(e.target) && !e.target.classList.contains('md')) cal.hidden = true;
  };
  document.addEventListener('pointerdown', outside);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target.elements, name = f.n.value.trim();
    const s = f.s.dataset.day ? Number(f.s.dataset.day) : parseStart(f.s.value);
    const en = f.e.dataset.day ? Number(f.e.dataset.day) : parseEnd(f.e.value, s);
    if (!name || s == null || en == null) return hooks.error('Enter a name and pick the dates');
    if (en < s) return hooks.error('The end is before the start');
    hooks.addPeriod(name, s, en);
  });
  draw();
}
