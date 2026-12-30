/** h('div.card', {onclick}, …kinder) – kleiner DOM-Helfer. Text wird nie als HTML gelesen. */
export function h(tag, props, ...children) {
  if (props === null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) {
    if (props !== undefined) children.unshift(props);
    props = {};
  }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  apply(el, props);
  append(el, children);
  return el;
}
/** Dasselbe für SVG-Elemente. */
export function s(tag, props = {}, ...children) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  apply(el, props);
  append(el, children);
  return el;
}
function apply(el, props) {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else el.setAttribute(k, v === true ? '' : v);
  }
}
function append(el, children) {
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c);
}
export const fill = (el, ...children) => { el.replaceChildren(); append(el, children); return el; };

export function segmented(options, value, onChange, label) {
  const root = h('div.segmented', { role: 'group', 'aria-label': label });
  const draw = () => fill(root, options.map(([key, text]) => h('button', {
    type: 'button', 'aria-pressed': String(key === value), onclick: () => { value = key; draw(); onChange(key); },
  }, text)));
  draw();
  return root;
}

export const badge = (cls, glyph, title) => h('span.badge', { 'data-cls': cls, title }, glyph);
/** Datum und Uhrzeit, z. B. „Heute, 11:44“ oder „30. Dez., 11:44“. */
export function fmtWhen(t) {
  const d = new Date(t), now = new Date();
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  const day = days === 0 ? 'Heute' : days === 1 ? 'Gestern' : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  return `${day}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
}
export const outcome = (g) => (g.score === 1 ? 'Sieg' : g.score === 0 ? 'Niederlage' : 'Remis');
export const pct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x)} %`);

let audio;
export function sound(kind) {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime({ move: 220, capture: 150, check: 420, end: 330 }[kind], t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.09);
    gain.gain.setValueAtTime(0.25, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(gain).connect(audio.destination);
    osc.start(t); osc.stop(t + 0.13);
  } catch { /* ohne Ton geht es auch */ }
}
