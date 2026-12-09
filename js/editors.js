// Document editor (rich text) and Data editor (spreadsheet).
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const P = (d) => `<path d="${d}"/>`;
const ico = (inner) => `<svg class="tb-ico" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const DOT3 = (ys) => ys.map((y) => `<circle cx="4.5" cy="${y}" r="1.2"/>`).join('');
const IC = {
  left: P('M4 6h16M4 10h10M4 14h16M4 18h10'), center: P('M4 6h16M7 10h10M4 14h16M7 18h10'),
  right: P('M4 6h16M10 10h10M4 14h16M10 18h10'), full: P('M4 6h16M4 10h16M4 14h16M4 18h16'),
  ul: P('M9 6h11M9 12h11M9 18h11') + DOT3([6, 12, 18]),
  ol: P('M9 6h11M9 12h11M9 18h11') + '<text x="2" y="8" font-size="6">1</text><text x="2" y="14" font-size="6">2</text><text x="2" y="20" font-size="6">3</text>',
  indent: P('M4 6h16M11 10h9M11 14h9M4 18h16M4 9l3.5 3L4 15'),
  outdent: P('M4 6h16M11 10h9M11 14h9M4 18h16M8 9L4.5 12 8 15'),
};

const head = (item) => `<div class="ed-head"><h1 class="ed-title" data-rename>${esc(item.name)}</h1>
  <span class="ed-status" data-status>Saved</span>
  <div class="ed-actions"><button type="button" data-do="undo">Undo</button><button type="button" data-do="redo">Redo</button><button type="button" data-do="save">Save</button></div></div>`;
const sizeGroup = '<div class="tg"><button type="button" data-size="-1" aria-label="Smaller">–</button><input class="size" inputmode="numeric" aria-label="Font size"><button type="button" data-size="1" aria-label="Bigger">+</button></div>';
const alignGroup = (opts) => `<div class="tg"><button type="button" data-alt aria-label="Align">${ico(IC.left)}<small>▾</small></button>
  <div class="tb-menu" hidden>${opts.map(([v, k]) => `<button type="button" data-al="${v}" aria-label="${v}">${ico(IC[k])}</button>`).join('')}</div></div>`;
const swatch = (label, attr, val) => `<label class="sw">${label}<input type="color" value="${val}" ${attr}></label>`;

function saver(root, doSave) {
  const st = root.querySelector('[data-status]');
  let timer = null, dirty = false, pending = Promise.resolve();
  const set = (t) => { st.textContent = t; };
  const flush = () => {
    clearTimeout(timer);
    if (!dirty) return pending;
    dirty = false;
    set('Saving');
    pending = doSave().then(() => set(dirty ? 'Unsaved' : 'Saved'));
    return pending;
  };
  const touch = () => { dirty = true; set('Unsaved'); clearTimeout(timer); timer = setTimeout(flush, 1500); };
  return { touch, flush, now: () => { dirty = true; return flush(); } };
}

function bindMenus(root) {
  root.addEventListener('click', (e) => {
    const alt = e.target.closest('[data-alt]');
    root.querySelectorAll('.tb-menu').forEach((m) => { if (!alt || m !== alt.nextElementSibling) m.hidden = true; });
    if (!alt) return;
    const m = alt.nextElementSibling, r = alt.getBoundingClientRect();
    m.style.left = `${r.left}px`; m.style.top = `${r.bottom + 6}px`;
    m.hidden = !m.hidden;
  });
  // keep the text selection / focus when pressing toolbar buttons
  root.addEventListener('mousedown', (e) => {
    if (e.target.closest('.toolbar, .ed-actions') && !e.target.closest('input')) e.preventDefault();
  });
}

/* ======================= DOCUMENT ======================= */
export function mountDoc(root, item, hooks) {
  root.innerHTML = head(item) + `<div class="toolbar">${sizeGroup}
    <div class="tg"><button type="button" data-cmd="bold" class="tb-b">B</button><button type="button" data-cmd="italic" class="tb-i">I</button><button type="button" data-cmd="underline" class="tb-u">U</button></div>
    ${alignGroup([['justifyLeft', 'left'], ['justifyCenter', 'center'], ['justifyRight', 'right'], ['justifyFull', 'full']])}
    <div class="tg"><button type="button" data-cmd="insertUnorderedList" aria-label="Bullets">${ico(IC.ul)}</button><button type="button" data-cmd="insertOrderedList" aria-label="Numbers">${ico(IC.ol)}</button></div>
    <div class="tg"><button type="button" data-cmd="indent" aria-label="Indent">${ico(IC.indent)}</button><button type="button" data-cmd="outdent" aria-label="Outdent">${ico(IC.outdent)}</button></div>
    <div class="tg">${swatch('T', 'data-color="foreColor"', '#000000')}${swatch('Bg', 'data-color="hiliteColor"', '#ffffff')}</div></div>
    <div class="doc-page" contenteditable="true" spellcheck="false"></div>`;
  const page = root.querySelector('.doc-page');
  const sizeInput = root.querySelector('.size');
  page.innerHTML = item.content || '';
  page.style.setProperty('--fs', item.size || 18);
  sizeInput.value = item.size || 18;
  const s = saver(root, async () => {
    item.content = page.innerHTML;
    item.size = Number(page.style.getPropertyValue('--fs')) || 18;
    await hooks.save();
  });

  let saved = null;
  const restore = () => {
    page.focus();
    if (saved) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved); }
  };
  const sync = () => {
    const sel = getSelection();
    const el = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (!el || !page.contains(el)) return;
    const base = Number(page.style.getPropertyValue('--fs')) || 18;
    sizeInput.value = Math.round(parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(page).fontSize) * base);
    ['bold', 'italic', 'underline'].forEach((c) => root.querySelector(`[data-cmd=${c}]`).classList.toggle('on', document.queryCommandState(c)));
  };
  const onSel = () => {
    const sel = getSelection();
    if (sel.rangeCount && page.contains(sel.anchorNode)) { saved = sel.getRangeAt(0).cloneRange(); sync(); }
  };
  document.addEventListener('selectionchange', onSel);

  const cmd = (name, val = null) => {
    restore();
    document.execCommand('styleWithCSS', false, name !== 'fontSize');
    document.execCommand(name, false, val);
    s.touch(); sync();
  };
  const applySize = (n) => {
    n = Math.max(8, Math.min(96, Math.round(n) || 18));
    sizeInput.value = n;
    restore();
    const sel = getSelection();
    if (sel.rangeCount && !sel.isCollapsed) {
      document.execCommand('styleWithCSS', false, false);
      document.execCommand('fontSize', false, '7');
      page.querySelectorAll('font[size="7"]').forEach((f) => {
        const sp = document.createElement('span');
        sp.style.fontSize = `calc(${n} * var(--fk))`;
        sp.append(...f.childNodes);
        sp.querySelectorAll('[style*="font-size"]').forEach((x) => { x.style.fontSize = ''; });
        f.replaceWith(sp);
      });
    } else page.style.setProperty('--fs', n);
    s.touch();
  };

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.cmd) cmd(b.dataset.cmd);
    else if (b.dataset.al) cmd(b.dataset.al);
    else if (b.dataset.size) applySize(Number(sizeInput.value) + Number(b.dataset.size));
    else if (b.dataset.do === 'undo') { restore(); document.execCommand('undo'); s.touch(); }
    else if (b.dataset.do === 'redo') { restore(); document.execCommand('redo'); s.touch(); }
    else if (b.dataset.do === 'save') s.now();
  });
  sizeInput.addEventListener('change', () => applySize(Number(sizeInput.value)));
  root.querySelectorAll('[data-color]').forEach((i) => i.addEventListener('change', () => cmd(i.dataset.color, i.value)));
  page.addEventListener('input', () => s.touch());
  page.addEventListener('paste', (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  root.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); s.now(); }
  });
  root.querySelector('[data-rename]').addEventListener('click', async (e) => {
    const n = await hooks.rename();
    if (n) { e.target.textContent = n; s.touch(); }
  });
  bindMenus(root);
  return { flush: s.flush, destroy: () => document.removeEventListener('selectionchange', onSel) };
}

/* ======================= SPREADSHEET ======================= */
export function mountSheet(root, item, hooks) {
  const COLS = 26, ROWS = 100;
  const cells = (item.cells ||= {});
  const colName = (c) => String.fromCharCode(65 + c);
  const ref = (r, c) => colName(c) + (r + 1);

  let h = '<table class="sheet"><thead><tr><th class="corner"></th>';
  for (let c = 0; c < COLS; c++) h += `<th>${colName(c)}</th>`;
  h += '</tr></thead><tbody>';
  for (let r = 0; r < ROWS; r++) {
    h += `<tr><th>${r + 1}</th>`;
    for (let c = 0; c < COLS; c++) h += `<td data-r="${r}" data-c="${c}"></td>`;
    h += '</tr>';
  }
  h += '</tbody></table>';

  root.innerHTML = head(item) + `<div class="toolbar">${sizeGroup}
    <div class="tg"><button type="button" data-fmt="b" class="tb-b">B</button><button type="button" data-fmt="i" class="tb-i">I</button><button type="button" data-fmt="u" class="tb-u">U</button></div>
    <div class="tg">${swatch('T', 'data-color="c"', '#000000')}${swatch('Bg', 'data-color="g"', '#ffffff')}</div>
    ${alignGroup([['left', 'left'], ['center', 'center'], ['right', 'right']])}</div>
    <div class="sheet-wrap" tabindex="0">${h}<input class="cell-edit" hidden></div>`;
  const wrap = root.querySelector('.sheet-wrap');
  const table = root.querySelector('.sheet');
  const ed = root.querySelector('.cell-edit');
  const sizeInput = root.querySelector('.size');
  const s = saver(root, () => hooks.save());
  const td = (r, c) => table.rows[r + 1].cells[c + 1];
  const raw = (r, c) => cells[ref(r, c)]?.v ?? '';

  // ---- formulas: + - * / ( ) and SUM AVERAGE MIN MAX COUNT with ranges like A1:B3
  function calc(r, c, d = 0) {
    const v = raw(r, c);
    if (v[0] !== '=') return v !== '' && v.trim() !== '' && !isNaN(v) ? Number(v) : v;
    if (d > 30) return '#CYCLE';
    let ex = v.slice(1).toUpperCase();
    if (!/^[A-Z0-9+\-*/().,:\s%^]*$/.test(ex)) return '#ERR';
    const num = (rr, cc) => { const x = calc(rr, cc, d + 1); return typeof x === 'number' ? x : (x === '' || isNaN(x) ? 0 : Number(x)); };
    ex = ex.replace(/([A-Z])(\d+):([A-Z])(\d+)/g, (_, c1, r1, c2, r2) => {
      const out = [];
      for (let rr = Math.min(+r1, +r2); rr <= Math.max(+r1, +r2); rr++)
        for (let cc = Math.min(c1.charCodeAt(0), c2.charCodeAt(0)); cc <= Math.max(c1.charCodeAt(0), c2.charCodeAt(0)); cc++) out.push(num(rr - 1, cc - 65));
      return `[${out}]`;
    });
    ex = ex.replace(/([A-Z])(\d+)(?![\d(])/g, (_, cc, rr) => num(+rr - 1, cc.charCodeAt(0) - 65)).replace(/\^/g, '**');
    try {
      const sum = (...a) => a.flat().reduce((x, y) => x + y, 0);
      const res = new Function('SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', `"use strict";return (${ex})`)(
        sum, (...a) => (a.flat().length ? sum(...a) / a.flat().length : 0),
        (...a) => Math.min(...a.flat()), (...a) => Math.max(...a.flat()), (...a) => a.flat().length);
      return Number.isFinite(res) ? Number(res.toFixed(10)) : '#ERR';
    } catch { return '#ERR'; }
  }

  function paint(r, c) {
    const t = td(r, c), x = cells[ref(r, c)];
    t.removeAttribute('style');
    if (!x) { t.textContent = ''; return; }
    const val = calc(r, c);
    t.textContent = val;
    Object.assign(t.style, {
      fontWeight: x.b ? '800' : '', fontStyle: x.i ? 'italic' : '', textDecoration: x.u ? 'underline' : '',
      color: x.c || '', backgroundColor: x.g || '', textAlign: x.a || (typeof val === 'number' ? 'right' : 'left'),
      fontSize: x.s ? `calc(${x.s} * var(--sk))` : '',
    });
  }
  const paintAll = () => { for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) paint(r, c); };
  paintAll();

  // ---- selection
  let a = { r: 0, c: 0 }, b = { r: 0, c: 0 }, marked = [], editing = false, dragging = false, wasActive = false;
  const rng = () => ({ r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) });
  const each = (fn) => { const g = rng(); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(r, c, ref(r, c)); };
  function showSel(scroll) {
    marked.forEach((t) => t.classList.remove('in', 'act'));
    marked = [];
    const g = rng();
    if (g.r1 !== g.r2 || g.c1 !== g.c2) each((r, c) => { const t = td(r, c); t.classList.add('in'); marked.push(t); });
    const t = td(a.r, a.c);
    t.classList.add('act'); marked.push(t);
    if (scroll) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function sync() {
    const x = cells[ref(a.r, a.c)] || {};
    sizeInput.value = x.s || 18;
    root.querySelectorAll('[data-fmt]').forEach((btn) => btn.classList.toggle('on', !!x[btn.dataset.fmt]));
    root.querySelector('[data-color=c]').value = x.c || '#000000';
    root.querySelector('[data-color=g]').value = x.g || '#ffffff';
  }
  const clamp = (n, max) => Math.max(0, Math.min(max - 1, n));
  function go(dr, dc, extend) {
    const base = extend ? b : a;
    const n = { r: clamp(base.r + dr, ROWS), c: clamp(base.c + dc, COLS) };
    if (extend) b = n; else { a = n; b = { ...n }; }
    showSel(true); sync();
  }

  // ---- changes + undo/redo
  const undo = [], redo = [];
  const snap = () => JSON.stringify(cells);
  const prune = () => Object.keys(cells).forEach((k) => { if (Object.keys(cells[k]).every((p) => p === 'v' && !cells[k].v)) delete cells[k]; });
  function mutate(fn) {
    undo.push(snap()); if (undo.length > 100) undo.shift();
    redo.length = 0;
    fn(); prune(); paintAll(); sync(); s.touch();
  }
  function swap(from, to) {
    if (!from.length) return;
    to.push(snap());
    const prev = JSON.parse(from.pop());
    Object.keys(cells).forEach((k) => delete cells[k]);
    Object.assign(cells, prev);
    paintAll(); sync(); s.touch();
  }
  const put = (r, c, v) => { (cells[ref(r, c)] ||= {}).v = v; };
  const fmt = (prop, val) => mutate(() => each((r, c, k) => {
    const x = (cells[k] ||= {});
    if (val == null) delete x[prop]; else x[prop] = val;
  }));
  const toggle = (prop) => { let all = true; each((r, c, k) => { if (!cells[k]?.[prop]) all = false; }); fmt(prop, all ? null : 1); };
  const applySize = (n) => fmt('s', Math.max(8, Math.min(72, Math.round(n) || 18)));

  // ---- cell editing
  function startEdit(text) {
    editing = true;
    const t = td(a.r, a.c);
    ed.style.cssText = `left:${t.offsetLeft}px;top:${t.offsetTop}px;width:${t.offsetWidth}px;height:${t.offsetHeight}px;font-size:${getComputedStyle(t).fontSize}`;
    ed.hidden = false;
    ed.value = text ?? raw(a.r, a.c);
    ed.focus();
  }
  function endEdit(commit, move) {
    if (!editing) return;
    editing = false; ed.hidden = true;
    if (commit && ed.value !== raw(a.r, a.c)) { const v = ed.value, r = a.r, c = a.c; mutate(() => put(r, c, v)); }
    wrap.focus({ preventScroll: true });
    if (move) go(move[0], move[1]);
  }
  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); endEdit(true, [1, 0]); }
    else if (e.key === 'Tab') { e.preventDefault(); endEdit(true, [0, e.shiftKey ? -1 : 1]); }
    else if (e.key === 'Escape') { e.preventDefault(); endEdit(false); }
  });
  ed.addEventListener('blur', () => endEdit(true));

  table.addEventListener('mousedown', (e) => {
    const t = e.target.closest('td');
    if (!t) return;
    endEdit(true);
    const n = { r: +t.dataset.r, c: +t.dataset.c };
    if (e.shiftKey) b = n;
    else { wasActive = a.r === n.r && a.c === n.c && b.r === n.r && b.c === n.c; a = n; b = { ...n }; }
    dragging = true; showSel(); sync();
  });
  table.addEventListener('mouseover', (e) => {
    const t = e.target.closest('td');
    if (dragging && t) { b = { r: +t.dataset.r, c: +t.dataset.c }; showSel(); }
  });
  const stopDrag = () => { dragging = false; };
  document.addEventListener('mouseup', stopDrag);
  table.addEventListener('dblclick', () => startEdit());
  table.addEventListener('click', (e) => { if (e.pointerType === 'touch' && wasActive && e.target.closest('td')) startEdit(); });

  wrap.addEventListener('keydown', (e) => {
    if (editing) return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); e.shiftKey ? swap(redo, undo) : swap(undo, redo); }
      else if (k === 'y') { e.preventDefault(); swap(redo, undo); }
      else if (k === 's') { e.preventDefault(); s.now(); }
      else if ('biu'.includes(k) && k.length === 1) { e.preventDefault(); toggle(k); }
      return;
    }
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (mv) { e.preventDefault(); go(mv[0], mv[1], e.shiftKey); }
    else if (e.key === 'Tab') { e.preventDefault(); go(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mutate(() => each((r, c, k) => { if (cells[k]) cells[k].v = ''; })); }
    else if (e.key.length === 1) { e.preventDefault(); startEdit(e.key); }
  });
  wrap.addEventListener('copy', (e) => {
    if (editing) return;
    e.preventDefault();
    const g = rng(), rows = [];
    for (let r = g.r1; r <= g.r2; r++) rows.push(Array.from({ length: g.c2 - g.c1 + 1 }, (_, i) => raw(r, g.c1 + i)).join('\t'));
    e.clipboardData.setData('text/plain', rows.join('\n'));
  });
  wrap.addEventListener('paste', (e) => {
    if (editing) return;
    e.preventDefault();
    const g = rng();
    const lines = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n');
    mutate(() => lines.forEach((line, i) => line.split('\t').forEach((v, j) => {
      if (g.r1 + i < ROWS && g.c1 + j < COLS) put(g.r1 + i, g.c1 + j, v);
    })));
  });

  // ---- toolbar + header
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.fmt) toggle(btn.dataset.fmt);
    else if (btn.dataset.al) fmt('a', btn.dataset.al);
    else if (btn.dataset.size) applySize(Number(sizeInput.value) + Number(btn.dataset.size));
    else if (btn.dataset.do === 'undo') swap(undo, redo);
    else if (btn.dataset.do === 'redo') swap(redo, undo);
    else if (btn.dataset.do === 'save') s.now();
  });
  sizeInput.addEventListener('change', () => applySize(Number(sizeInput.value)));
  root.querySelectorAll('[data-color]').forEach((i) => i.addEventListener('change', () => fmt(i.dataset.color, i.value)));
  root.querySelector('[data-rename]').addEventListener('click', async (e) => {
    const n = await hooks.rename();
    if (n) { e.target.textContent = n; s.touch(); }
  });
  bindMenus(root);
  showSel(); sync();
  return { flush: s.flush, destroy: () => document.removeEventListener('mouseup', stopDrag) };
}
