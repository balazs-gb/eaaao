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
  grid: P('M4 4h16v16H4zM12 4v16M4 12h16'),
  wrapO: P('M5 5v14M9 12h10M15 8l4 4-4 4'), wrapW: P('M4 7h16M4 12h11a3.5 3.5 0 0 1 0 7h-4M13 16.5L10.5 19l2.5 2.5'), wrapC: P('M4 5v14M20 5v14M8 12h8'),
  merge: P('M4 4h16v16H4zM4 12h5M20 12h-5M7 9.5L9.5 12 7 14.5M17 9.5L14.5 12 17 14.5'),
  rows: P('M4 4h16v16H4zM4 10h16M4 15h16M10 4v16'),
};
const bi = (bold) => `<path class="f" d="M4 4h16v16H4zM12 4v16M4 12h16"/><path d="${bold}"/>`;
const BD = [['all', 'M4 4h16v16H4zM12 4v16M4 12h16'], ['inner', 'M12 4v16M4 12h16'], ['h', 'M4 12h16'], ['v', 'M12 4v16'], ['outer', 'M4 4h16v16H4z'],
  ['left', 'M4 4v16'], ['top', 'M4 4h16'], ['right', 'M20 4v16'], ['bottom', 'M4 20h16'], ['clear', 'M6 18L18 6']];
const OPS = [['rowa', 'Insert row above'], ['rowb', 'Insert row below'], ['cola', 'Insert column left'], ['colb', 'Insert column right'],
  ['rowd', 'Delete row(s)'], ['cold', 'Delete column(s)'], ['mg-all', 'Merge cells'], ['mg-un', 'Unmerge cells']];
const opsHtml = () => OPS.map(([k, l]) => `<button type="button" data-op="${k}">${l}</button>`).join('');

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
    pending = doSave().then(() => set(dirty ? 'Unsaved' : 'Saved'), (err) => { console.error(err); dirty = true; set('Save failed'); });
    return pending;
  };
  const touch = () => { dirty = true; set('Unsaved'); clearTimeout(timer); timer = setTimeout(flush, 1500); };
  return { touch, flush, set, now: () => { dirty = true; return flush(); } };
}

function bindMenus(root) {
  root.addEventListener('click', (e) => {
    if (e.target.closest('.tb-menu') && e.target.closest('input, select, label')) return;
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
  page.contentEditable = 'false';
  page.style.setProperty('--fs', hooks.size || 18);
  sizeInput.value = hooks.size || 18;
  const s = saver(root, () => hooks.save({ html: page.innerHTML, size: Number(page.style.getPropertyValue('--fs')) || 18 }));
  s.set('Loading…');
  hooks.load().then((html) => { page.innerHTML = html; page.contentEditable = 'true'; s.set('Saved'); },
    (err) => { console.error(err); s.set('Could not load'); });

  let saved = null;
  const restore = () => {
    page.focus();
    if (saved) { const sel = getSelection(); sel.removeAllRanges(); sel.addRange(saved); }
  };
  const sync = () => {
    const sel = getSelection();
    if (!sel.rangeCount) return;
    const rg = sel.getRangeAt(0);
    let n = rg.startContainer; // the first piece of selected text decides which size is shown
    if (n.nodeType === 1) { n = n.childNodes[rg.startOffset] || n; if (n.nodeType === 1) n = document.createTreeWalker(n, NodeFilter.SHOW_TEXT).nextNode() || n; }
    const el = n.nodeType === 1 ? n : n.parentElement;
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
    if (sel.rangeCount && !sel.isCollapsed && page.contains(sel.anchorNode)) {
      document.execCommand('styleWithCSS', false, false);
      document.execCommand('fontSize', false, '7');
      const made = [];
      page.querySelectorAll('font[size="7"]').forEach((f) => {
        const sp = document.createElement('span');
        sp.style.fontSize = `calc(${n} * var(--fk))`;
        sp.append(...f.childNodes);
        sp.querySelectorAll('[style*="font-size"]').forEach((x) => { x.style.fontSize = ''; });
        f.replaceWith(sp);
        made.push(sp);
      });
      if (made.length) { // keep the text selected so + / - can be pressed again
        const r = document.createRange();
        r.setStartBefore(made[0]); r.setEndAfter(made[made.length - 1]);
        sel.removeAllRanges(); sel.addRange(r);
        saved = r.cloneRange();
      }
    } else { // nothing selected: the whole document gets the new size
      page.querySelectorAll('[style*="font-size"]').forEach((x) => { x.style.fontSize = ''; });
      page.style.setProperty('--fs', n);
    }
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
  const MAXR = 500, MAXC = 52, DW = 96, DH = 28;
  const K = (r, c) => `${r},${c}`;
  const colName = (c) => (c >= 26 ? String.fromCharCode(64 + Math.floor(c / 26)) : '') + String.fromCharCode(65 + (c % 26));
  const colNum = (t) => [...t].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  let R = 100, C = 26, cells = {}, merges = [], colw = {}, rowh = {}, sheetId = 0, extraR = 0, extraC = 0, mapM = {};
  let ready = false, bdStyle = 'SOLID', bdColor = '#000000';

  const wrapBtn = (w, k, label) => `<button type="button" data-w="${w}" aria-label="${label}" title="${label}">${ico(IC[k])}</button>`;
  root.innerHTML = head(item) + `<div class="toolbar">${sizeGroup}
    <div class="tg"><button type="button" data-fmt="b" class="tb-b">B</button><button type="button" data-fmt="i" class="tb-i">I</button><button type="button" data-fmt="u" class="tb-u">U</button></div>
    <div class="tg">${swatch('T', 'data-color="c"', '#000000')}${swatch('Bg', 'data-color="g"', '#ffffff')}</div>
    ${alignGroup([['left', 'left'], ['center', 'center'], ['right', 'right']])}
    <div class="tg"><button type="button" data-alt aria-label="Borders">${ico(IC.grid)}</button>
      <div class="tb-menu" hidden><div class="bd-grid">${BD.map(([k, d]) => `<button type="button" data-bd="${k}" aria-label="${k}">${ico(bi(d))}</button>`).join('')}</div>
      <div class="bd-side"><label class="sw" title="Border color">✎<input type="color" value="#000000" data-bdcolor></label>
      <select data-bdstyle aria-label="Border style"><option value="SOLID">Thin</option><option value="SOLID_MEDIUM">Medium</option><option value="SOLID_THICK">Thick</option><option value="DASHED">Dashed</option><option value="DOTTED">Dotted</option></select></div></div></div>
    <div class="tg"><button type="button" data-alt aria-label="Text wrapping">${ico(IC.wrapO)}</button>
      <div class="tb-menu" hidden>${wrapBtn('overflow', 'wrapO', 'Overflow')}${wrapBtn('wrap', 'wrapW', 'Wrap')}${wrapBtn('clip', 'wrapC', 'Clip')}</div></div>
    <div class="tg"><button type="button" data-alt aria-label="Merge cells">${ico(IC.merge)}</button>
      <div class="tb-menu col" hidden><button type="button" data-op="mg-all">Merge all</button><button type="button" data-op="mg-v">Merge vertically</button><button type="button" data-op="mg-h">Merge horizontally</button><button type="button" data-op="mg-un">Unmerge</button></div></div>
    <div class="tg"><button type="button" data-alt aria-label="Rows and columns">${ico(IC.rows)}</button><div class="tb-menu col" hidden>${opsHtml()}</div></div></div>
    <div class="sheet-wrap" tabindex="0"><table class="sheet"></table><input class="cell-edit" hidden></div>
    <div class="tb-menu col ctx" hidden>${opsHtml()}</div>`;
  const wrap = root.querySelector('.sheet-wrap'), table = root.querySelector('.sheet'), ed = root.querySelector('.cell-edit');
  const sizeInput = root.querySelector('.size'), ctx = root.querySelector('.ctx');
  const s = saver(root, () => hooks.save({ sheetId, R, C, cells, merges, colw, rowh, extraR, extraC }));
  s.set('Loading…');
  const td = (r, c) => table.rows[r + 1].cells[c + 1];
  const raw = (r, c) => cells[K(r, c)]?.v ?? '';

  // ---- formulas: + - * / ^ ( ), SUM AVERAGE MIN MAX COUNT, ranges like A1:B3
  function calc(r, c, d = 0) {
    const v = raw(r, c);
    if (v[0] !== '=') return v !== '' && v.trim() !== '' && !isNaN(v) ? Number(v) : v;
    if (d > 30) return '#CYCLE';
    let ex = v.slice(1).toUpperCase();
    if (!/^[A-Z0-9+\-*/().,:\s%^]*$/.test(ex)) return '#ERR';
    const num = (rr, cc) => { const x = calc(rr, cc, d + 1); return typeof x === 'number' ? x : x === '' || isNaN(x) ? 0 : Number(x); };
    ex = ex.replace(/([A-Z]{1,2})(\d+):([A-Z]{1,2})(\d+)/g, (_, c1, r1, c2, r2) => {
      const out = [], [ca, cb] = [colNum(c1), colNum(c2)].sort((x, y) => x - y), [ra, rb] = [+r1, +r2].sort((x, y) => x - y);
      for (let rr = ra; rr <= rb; rr++) for (let cc = ca; cc <= cb; cc++) out.push(num(rr - 1, cc));
      return `[${out}]`;
    });
    ex = ex.replace(/([A-Z]{1,2})(\d+)(?![\d(])/g, (_, cl, rw) => num(+rw - 1, colNum(cl))).replace(/\^/g, '**');
    try {
      const sum = (...a) => a.flat().reduce((x, y) => x + y, 0);
      const res = new Function('SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', `"use strict";return (${ex})`)(
        sum, (...a) => (a.flat().length ? sum(...a) / a.flat().length : 0),
        (...a) => Math.min(...a.flat()), (...a) => Math.max(...a.flat()), (...a) => a.flat().length);
      return Number.isFinite(res) ? Number(res.toFixed(10)) : '#ERR';
    } catch { return '#ERR'; }
  }

  // ---- drawing
  const bcss = (v) => {
    const [st, col] = v.split('|');
    const w = st === 'SOLID_THICK' || st === 'DOUBLE' ? 0.3 : st === 'SOLID_MEDIUM' ? 0.2 : 0.1;
    return `${w}rem ${st === 'DASHED' ? 'dashed' : st === 'DOTTED' ? 'dotted' : st === 'DOUBLE' ? 'double' : 'solid'} ${col}`;
  };
  function paint(r, c) {
    const t = td(r, c), x = cells[K(r, c)], m = mapM[K(r, c)], st = t.style;
    t.removeAttribute('style'); t.colSpan = 1; t.rowSpan = 1;
    if (m && !(m.r1 === r && m.c1 === c)) { st.display = 'none'; t.textContent = ''; return; }
    const rs = m ? m.r2 - m.r1 : 0, cs = m ? m.c2 - m.c1 : 0;
    if (m) { t.colSpan = cs + 1; t.rowSpan = rs + 1; }
    const top = r === 0 && x?.bd?.t, left = c === 0 && x?.bd?.l;
    const bot = cells[K(r + rs, c)]?.bd?.b || cells[K(r + rs + 1, c)]?.bd?.t;
    const rig = cells[K(r, c + cs)]?.bd?.r || cells[K(r, c + cs + 1)]?.bd?.l;
    if (top) st.borderTop = bcss(top);
    if (left) st.borderLeft = bcss(left);
    if (bot) st.borderBottom = bcss(bot);
    if (rig) st.borderRight = bcss(rig);
    if (!x) { t.textContent = ''; return; }
    let val = calc(r, c);
    if (val === '#ERR' && x.fv != null) val = x.fv;
    t.textContent = val;
    Object.assign(st, {
      fontWeight: x.b ? '800' : '', fontStyle: x.i ? 'italic' : '', textDecoration: x.u ? 'underline' : '',
      color: x.c || '', backgroundColor: x.g || '', textAlign: x.a || (typeof val === 'number' ? 'right' : 'left'),
      fontSize: x.s ? `calc(${x.s} * var(--sk))` : '',
    });
    if (x.w === 'wrap') { st.whiteSpace = 'normal'; st.overflowWrap = 'anywhere'; st.overflow = 'hidden'; }
    else if (x.w === 'clip' || raw(r, c + cs + 1) !== '') st.overflow = 'hidden';
  }
  function paintAll() {
    mapM = {};
    merges.forEach((m) => { for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) mapM[K(r, c)] = m; });
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) paint(r, c);
  }
  let marked = [];
  function build() {
    let h = `<colgroup><col style="width:3.2rem">${Array.from({ length: C }, (_, c) => `<col style="width:${(colw[c] ?? DW) / 10}rem">`).join('')}</colgroup><thead><tr><th class="corner"></th>`;
    for (let c = 0; c < C; c++) h += `<th data-hc="${c}">${colName(c)}<i class="rz" data-i="${c}"></i></th>`;
    h += '</tr></thead><tbody>';
    for (let r = 0; r < R; r++) {
      h += `<tr style="height:${(rowh[r] ?? DH) / 10}rem"><th data-hr="${r}">${r + 1}<i class="rzr" data-i="${r}"></i></th>`;
      for (let c = 0; c < C; c++) h += `<td data-r="${r}" data-c="${c}"></td>`;
      h += '</tr>';
    }
    table.innerHTML = `${h}</tbody>`;
    setWidth();
    marked = [];
  }
  const setWidth = () => { let w = 32; for (let c = 0; c < C; c++) w += colw[c] ?? DW; table.style.width = `${w / 10}rem`; };

  // ---- selection (a = active cell, b = other corner)
  let a = { r: 0, c: 0 }, b = { r: 0, c: 0 }, editing = false, dragging = false, wasActive = false;
  function rng() {
    let g = { r1: Math.min(a.r, b.r), r2: Math.max(a.r, b.r), c1: Math.min(a.c, b.c), c2: Math.max(a.c, b.c) };
    for (let again = true; again;) {
      again = false;
      for (const m of merges) {
        if (m.r1 <= g.r2 && m.r2 >= g.r1 && m.c1 <= g.c2 && m.c2 >= g.c1 && (m.r1 < g.r1 || m.r2 > g.r2 || m.c1 < g.c1 || m.c2 > g.c2)) {
          g = { r1: Math.min(g.r1, m.r1), r2: Math.max(g.r2, m.r2), c1: Math.min(g.c1, m.c1), c2: Math.max(g.c2, m.c2) };
          again = true;
        }
      }
    }
    return g;
  }
  const each = (fn) => { const g = rng(); for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) fn(r, c, K(r, c)); };
  const anchor = (r, c) => { const m = mapM[K(r, c)]; return m ? { r: m.r1, c: m.c1 } : { r, c }; };
  function showSel(scroll) {
    marked.forEach((t) => t.classList.remove('in', 'act', 'hl'));
    marked = [];
    const g = rng(), am = mapM[K(a.r, a.c)];
    const single = (g.r1 === g.r2 && g.c1 === g.c2) || (am && g.r1 === am.r1 && g.r2 === am.r2 && g.c1 === am.c1 && g.c2 === am.c2);
    const mark = (t, cls) => { if (t) { t.classList.add(cls); marked.push(t); } };
    if (!single) each((r, c) => mark(td(r, c), 'in'));
    for (let c = g.c1; c <= g.c2; c++) mark(table.tHead.rows[0].cells[c + 1], 'hl');
    for (let r = g.r1; r <= g.r2; r++) mark(table.rows[r + 1].cells[0], 'hl');
    mark(td(a.r, a.c), 'act');
    if (scroll) td(a.r, a.c).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function sync() {
    const x = cells[K(a.r, a.c)] || {};
    sizeInput.value = x.s || 18;
    root.querySelectorAll('[data-fmt]').forEach((btn) => btn.classList.toggle('on', !!x[btn.dataset.fmt]));
    root.querySelector('[data-color=c]').value = x.c || '#000000';
    root.querySelector('[data-color=g]').value = x.g || '#ffffff';
  }
  const clamp = (n, max) => Math.max(0, Math.min(max - 1, n));
  function fixSel() {
    a = anchor(clamp(a.r, R), clamp(a.c, C)); b = { r: clamp(b.r, R), c: clamp(b.c, C) };
    showSel();
  }
  function go(dr, dc, extend) {
    const base = extend ? b : a, n = { r: clamp(base.r + dr, R), c: clamp(base.c + dc, C) };
    if (extend) b = n; else { a = anchor(n.r, n.c); b = { ...a }; }
    showSel(true); sync();
  }

  // ---- changes, undo / redo
  const undo = [], redo = [];
  const snap = () => JSON.stringify({ R, C, cells, merges, colw, rowh });
  const restore = (str) => { ({ R, C, cells, merges, colw, rowh } = JSON.parse(str)); };
  const prune = () => Object.keys(cells).forEach((k) => { if (Object.keys(cells[k]).every((p) => p === 'v' && !cells[k].v)) delete cells[k]; });
  function mutate(fn, rebuild) {
    undo.push(snap()); if (undo.length > 100) undo.shift();
    redo.length = 0;
    fn(); prune();
    if (rebuild) build();
    paintAll(); fixSel(); sync(); s.touch();
  }
  function swap(from, to) {
    if (!from.length) return;
    to.push(snap()); restore(from.pop());
    build(); paintAll(); fixSel(); sync(); s.touch();
  }
  const put = (r, c, v) => { const x = (cells[K(r, c)] ||= {}); x.v = v; delete x.fv; };
  const fmt = (prop, val) => mutate(() => each((r, c, k) => { const x = (cells[k] ||= {}); if (val == null) delete x[prop]; else x[prop] = val; }));
  const toggle = (prop) => { let all = true; each((r, c, k) => { if (!cells[k]?.[prop]) all = false; }); fmt(prop, all ? null : 1); };
  const applySize = (n) => fmt('s', Math.max(8, Math.min(72, Math.round(n) || 18)));

  function setEdge(r, c, side, val) {
    const o = { t: [-1, 0, 'b'], b: [1, 0, 't'], l: [0, -1, 'r'], r: [0, 1, 'l'] }[side];
    const one = (rr, cc, sd) => {
      if (rr < 0 || cc < 0 || rr >= R || cc >= C) return;
      const x = (cells[K(rr, cc)] ||= {});
      x.bd ||= {};
      if (val) x.bd[sd] = val; else delete x.bd[sd];
      if (!Object.keys(x.bd).length) delete x.bd;
    };
    one(r, c, side); one(r + o[0], c + o[1], o[2]);
  }
  function borders(kind) {
    const g = rng(), val = `${bdStyle}|${bdColor}`;
    mutate(() => each((r, c) => {
      const top = r === g.r1, bot = r === g.r2, lef = c === g.c1, rig = c === g.c2;
      const set = (sd, on) => { if (on) setEdge(r, c, sd, val); };
      if (kind === 'clear') return ['t', 'b', 'l', 'r'].forEach((sd) => setEdge(r, c, sd, null));
      if (kind === 'all') ['t', 'b', 'l', 'r'].forEach((sd) => set(sd, true));
      if (kind === 'outer') { set('t', top); set('b', bot); set('l', lef); set('r', rig); }
      if (kind === 'inner') { set('t', !top); set('b', !bot); set('l', !lef); set('r', !rig); }
      if (kind === 'h') { set('t', !top); set('b', !bot); }
      if (kind === 'v') { set('l', !lef); set('r', !rig); }
      if (kind === 'top') set('t', top);
      if (kind === 'bottom') set('b', bot);
      if (kind === 'left') set('l', lef);
      if (kind === 'right') set('r', rig);
    }));
  }
  function doMerge(kind) {
    const g = rng();
    mutate(() => {
      merges = merges.filter((m) => !(m.r1 <= g.r2 && m.r2 >= g.r1 && m.c1 <= g.c2 && m.c2 >= g.c1));
      if (kind === 'un') return;
      const add = (r1, c1, r2, c2) => {
        if (r1 === r2 && c1 === c2) return;
        merges.push({ r1, c1, r2, c2 });
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (!(r === r1 && c === c1) && cells[K(r, c)]) cells[K(r, c)].v = '';
      };
      if (kind === 'all') add(g.r1, g.c1, g.r2, g.c2);
      else if (kind === 'v') for (let c = g.c1; c <= g.c2; c++) add(g.r1, c, g.r2, c);
      else for (let r = g.r1; r <= g.r2; r++) add(r, g.c1, r, g.c2);
    });
  }
  // insert (n > 0) or delete (n < 0) |n| rows/columns at index `at`
  function shift(axis, at, n) {
    const isR = axis === 'r', end = at - n - 1;
    const f = (i) => (n > 0 ? (i >= at ? i + n : i) : i > end ? i + n : i);
    const gone = (i) => n < 0 && i >= at && i <= end;
    const nc = {};
    for (const [k, x] of Object.entries(cells)) {
      const [r, c] = k.split(',').map(Number), i = isR ? r : c;
      if (!gone(i)) nc[isR ? K(f(i), c) : K(r, f(i))] = x;
    }
    cells = nc;
    const ns = {};
    for (const [i, w] of Object.entries(isR ? rowh : colw)) if (!gone(+i)) ns[f(+i)] = w;
    if (isR) { rowh = ns; R += n; } else { colw = ns; C += n; }
    const g2 = (i, hi) => (n > 0 ? (i >= at ? i + n : i) : i > end ? i + n : i >= at ? (hi ? at - 1 : at) : i);
    merges = merges.map((m) => {
      const lo = g2(isR ? m.r1 : m.c1, false), hi = g2(isR ? m.r2 : m.c2, true);
      return hi < lo ? null : isR ? { ...m, r1: lo, r2: hi } : { ...m, c1: lo, c2: hi };
    }).filter((m) => m && (m.r1 < m.r2 || m.c1 < m.c2));
  }
  function op(name) {
    const g = rng(), nr = g.r2 - g.r1 + 1, nc = g.c2 - g.c1 + 1;
    if (name.startsWith('mg-')) return doMerge(name.slice(3));
    const run = (axis, at, n) => mutate(() => shift(axis, at, n), true);
    if (name === 'rowa' && R + nr <= MAXR) run('r', g.r1, nr);
    else if (name === 'rowb' && R + nr <= MAXR) run('r', g.r2 + 1, nr);
    else if (name === 'cola' && C + nc <= MAXC) run('c', g.c1, nc);
    else if (name === 'colb' && C + nc <= MAXC) run('c', g.c2 + 1, nc);
    else if (name === 'rowd' && R - nr >= 1) run('r', g.r1, -nr);
    else if (name === 'cold' && C - nc >= 1) run('c', g.c1, -nc);
  }

  // ---- cell editing
  function startEdit(text) {
    if (!ready) return;
    editing = true;
    const t = td(a.r, a.c);
    ed.style.cssText = `left:${t.offsetLeft}px;top:${t.offsetTop}px;width:${Math.max(t.offsetWidth, 90)}px;height:${t.offsetHeight}px;font-size:${getComputedStyle(t).fontSize}`;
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

  // ---- mouse: select cells, rows, columns; resize; right-click menu
  wrap.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.rz, .rzr');
    if (!h || !ready) return;
    e.preventDefault();
    const isCol = h.classList.contains('rz'), i = +h.dataset.i, before = snap();
    const u = parseFloat(getComputedStyle(document.documentElement).fontSize) / 10;
    const start = isCol ? e.clientX : e.clientY, size0 = isCol ? colw[i] ?? DW : rowh[i] ?? DH;
    let size = size0;
    h.setPointerCapture(e.pointerId);
    const mv = (ev) => {
      size = Math.max(isCol ? 30 : 18, Math.round(size0 + ((isCol ? ev.clientX : ev.clientY) - start) / u));
      if (isCol) { colw[i] = size; table.querySelectorAll('col')[i + 1].style.width = `${size / 10}rem`; setWidth(); }
      else { rowh[i] = size; table.rows[i + 1].style.height = `${size / 10}rem`; }
    };
    const up = () => {
      h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up);
      if (size !== size0) { undo.push(before); redo.length = 0; s.touch(); }
    };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  });
  wrap.addEventListener('mousedown', (e) => {
    if (e.target.closest('.rz, .rzr') || !ready) return;
    if (e.button === 2) return;
    endEdit(true);
    const th = e.target.closest('th'), t = e.target.closest('td');
    if (th) {
      if (th.classList.contains('corner')) { a = { r: 0, c: 0 }; b = { r: R - 1, c: C - 1 }; }
      else if (th.dataset.hc != null) { const c = +th.dataset.hc; if (e.shiftKey) b = { r: R - 1, c }; else { a = { r: 0, c }; b = { r: R - 1, c }; } }
      else { const r = +th.dataset.hr; if (e.shiftKey) b = { r, c: C - 1 }; else { a = { r, c: 0 }; b = { r, c: C - 1 }; } }
      showSel(); sync(); return;
    }
    if (!t) return;
    const n = anchor(+t.dataset.r, +t.dataset.c);
    if (e.shiftKey) b = n;
    else { wasActive = a.r === n.r && a.c === n.c && b.r === n.r && b.c === n.c; a = n; b = { ...n }; }
    dragging = true; showSel(); sync();
  });
  wrap.addEventListener('mouseover', (e) => {
    const t = e.target.closest('td');
    if (dragging && t) { b = { r: +t.dataset.r, c: +t.dataset.c }; showSel(); }
  });
  const stopDrag = () => { dragging = false; };
  document.addEventListener('mouseup', stopDrag);
  wrap.addEventListener('dblclick', (e) => { if (e.target.closest('td')) startEdit(); });
  wrap.addEventListener('click', (e) => { if (e.pointerType === 'touch' && wasActive && e.target.closest('td')) startEdit(); });
  wrap.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!ready) return;
    const t = e.target.closest('td'), th = e.target.closest('th'), g = rng();
    if (t) {
      const r = +t.dataset.r, c = +t.dataset.c;
      if (r < g.r1 || r > g.r2 || c < g.c1 || c > g.c2) { a = anchor(r, c); b = { ...a }; }
    } else if (th?.dataset.hc != null) { const c = +th.dataset.hc; if (c < g.c1 || c > g.c2) { a = { r: 0, c }; b = { r: R - 1, c }; } }
    else if (th?.dataset.hr != null) { const r = +th.dataset.hr; if (r < g.r1 || r > g.r2) { a = { r, c: 0 }; b = { r, c: C - 1 }; } }
    showSel();
    root.querySelectorAll('.tb-menu').forEach((m) => { m.hidden = true; });
    ctx.hidden = false;
    ctx.style.left = `${Math.min(e.clientX, innerWidth - 230)}px`;
    ctx.style.top = `${Math.min(e.clientY, innerHeight - 300)}px`;
  });

  // ---- keyboard, copy, paste
  wrap.addEventListener('keydown', (e) => {
    if (editing || !ready) return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); e.shiftKey ? swap(redo, undo) : swap(undo, redo); }
      else if (k === 'y') { e.preventDefault(); swap(redo, undo); }
      else if (k === 's') { e.preventDefault(); s.now(); }
      else if (k === 'a') { e.preventDefault(); a = { r: 0, c: 0 }; b = { r: R - 1, c: C - 1 }; showSel(); }
      else if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); toggle(k); }
      return;
    }
    const mv = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (mv) { e.preventDefault(); go(mv[0], mv[1], e.shiftKey); }
    else if (e.key === 'Tab') { e.preventDefault(); go(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); mutate(() => each((r, c, k) => { if (cells[k]) { cells[k].v = ''; delete cells[k].fv; } })); }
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
    if (editing || !ready) return;
    e.preventDefault();
    const g = rng(), lines = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '').split('\n');
    mutate(() => lines.forEach((line, i) => line.split('\t').forEach((v, j) => { if (g.r1 + i < R && g.c1 + j < C) put(g.r1 + i, g.c1 + j, v); })));
  });

  // ---- toolbar and header
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn || !ready) return;
    if (btn.dataset.fmt) toggle(btn.dataset.fmt);
    else if (btn.dataset.al) fmt('a', btn.dataset.al);
    else if (btn.dataset.w) fmt('w', btn.dataset.w === 'overflow' ? null : btn.dataset.w);
    else if (btn.dataset.bd) borders(btn.dataset.bd);
    else if (btn.dataset.op) op(btn.dataset.op);
    else if (btn.dataset.size) applySize(Number(sizeInput.value) + Number(btn.dataset.size));
    else if (btn.dataset.do === 'undo') swap(undo, redo);
    else if (btn.dataset.do === 'redo') swap(redo, undo);
    else if (btn.dataset.do === 'save') s.now();
  });
  sizeInput.addEventListener('change', () => applySize(Number(sizeInput.value)));
  root.querySelectorAll('[data-color]').forEach((i) => i.addEventListener('change', () => fmt(i.dataset.color, i.value)));
  root.querySelector('[data-bdcolor]').addEventListener('input', (e) => { bdColor = e.target.value; });
  root.querySelector('[data-bdstyle]').addEventListener('change', (e) => { bdStyle = e.target.value; });
  root.querySelector('[data-rename]').addEventListener('click', async (e) => {
    const n = await hooks.rename();
    if (n) { e.target.textContent = n; s.touch(); }
  });
  bindMenus(root);

  // ---- load the real Google Sheet
  hooks.load().then((m) => {
    ({ R, C, cells, merges, colw, rowh } = m);
    sheetId = m.sheetId; extraR = m.extraR || 0; extraC = m.extraC || 0;
    build(); paintAll(); showSel(); sync();
    ready = true; s.set('Saved');
    wrap.focus({ preventScroll: true });
  }, (err) => { console.error(err); s.set('Could not load'); });
  return { flush: s.flush, destroy: () => document.removeEventListener('mouseup', stopDrag) };
}
