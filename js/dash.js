// Dashed outlines with round ends (CSS dashed borders can't do that).
// Any element matching SEL gets an SVG outline that follows its size, radius, border width and --dash-c color.
const SEL = '.new-card, .item-new, .add-tile, .new-task';
const NS = 'http://www.w3.org/2000/svg';

function draw(el) {
  const cs = getComputedStyle(el);
  const w = el.offsetWidth, h = el.offsetHeight, sw = parseFloat(cs.borderTopWidth) || 2;
  if (!w || !h) return;
  const color = cs.getPropertyValue('--dash-c').trim() || '#dedede';
  const iw = w - sw, ih = h - sw;
  const r = Math.max(0, Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2) - sw / 2);
  const perimeter = 2 * (iw + ih) - (8 - 2 * Math.PI) * r;
  const n = Math.max(4, Math.round(perimeter / (sw * 6))); // whole number of dashes, so the loop closes evenly
  const period = perimeter / n, dash = Math.max(0.1, period * 0.64 - sw);
  let svg = el.querySelector(':scope > svg.dash');
  if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'dash'); svg.setAttribute('aria-hidden', 'true'); el.append(svg); }
  svg.setAttribute('width', w); svg.setAttribute('height', h); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.style.left = svg.style.top = `${-sw}px`;
  svg.innerHTML = `<rect x="${sw / 2}" y="${sw / 2}" width="${iw}" height="${ih}" rx="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${dash} ${period - dash}"/>`;
}

export function initDashes(root) {
  const ro = new ResizeObserver((entries) => entries.forEach((e) => draw(e.target)));
  const scan = () => root.querySelectorAll(SEL).forEach((el) => {
    if (el._dash) return;
    el._dash = true; ro.observe(el); draw(el);
  });
  new MutationObserver(scan).observe(root, { childList: true, subtree: true });
  scan();
}
