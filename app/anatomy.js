/* The picture in Form tips: a body from the front and from the back, bones and all, with the muscles a move works coloured in.
   Made from real 3D anatomy (craft/anatomy). Every muscle is its own grey picture on one sheet, coloured here, so one file does for every move.

     anatomy({ main: ['quads'], help: ['abs'] })     gives an element, or null if there is nothing to show

   The names are those in muscles.js. The words beside it say the same thing, so nothing depends on seeing the colours. */
import { SIZE, MAP } from './anatomy-map.js';
import { inWords } from './muscles.js';

export const COLOURS = { main: '#ff2c16', help: '#ffb12b' };
const [W, H] = SIZE, GAP = 26, LEAST = .5, PAD = 34;
let sheet = null; const getSheet = () => sheet ||= new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = () => { sheet = null; no(new Error('no picture')); }; i.src = new URL('./anatomy.webp', import.meta.url); });

/** Which part of the body to show, top and bottom: all that is coloured, and never less than half of him */
export function span(names) {
  const boxes = Object.values(MAP).flatMap(v => names.filter(n => v[n]).map(n => v[n])); if (!boxes.length) return [0, H];
  let a = Math.max(0, Math.min(...boxes.map(b => b[5])) - PAD), b = Math.min(H, Math.max(...boxes.map(x => x[5] + x[3])) + PAD); const least = H * LEAST;
  if (a < H * .16) a = 0; if (b - a < least) { a = Math.max(0, Math.min(H - least, (a + b) / 2 - least / 2)); b = a + least; } return [Math.round(a), Math.round(b)];
}
export function draw(canvas, image, { main, help }) {
  const [a, b] = span([...main, ...help]), g = canvas.getContext('2d'); canvas.width = W * 2 + GAP; canvas.height = b - a;
  const tint = document.createElement('canvas'), t = tint.getContext('2d');
  Object.values(MAP).forEach((view, k) => { const left = k * (W + GAP), [x, y, w, h] = view.base; g.save(); g.beginPath(); g.rect(left, 0, W, b - a); g.clip(); g.drawImage(image, x, y, w, h, left, -a, w, h);
    for (const list of [help, main]) for (const [name, [sx, sy, sw, sh, ox, oy]] of Object.entries(view)) if (name !== 'base' && list.includes(name)) {
      tint.width = sw; tint.height = sh; t.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh); t.globalCompositeOperation = 'multiply'; t.fillStyle = COLOURS[list === main ? 'main' : 'help']; t.fillRect(0, 0, sw, sh); t.globalCompositeOperation = 'destination-in'; t.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh); t.globalCompositeOperation = 'source-over'; g.drawImage(tint, left + ox, oy - a); }
    g.restore(); });
}
export function anatomy(worked, words = 'Works') {
  const { main, help } = worked, all = [...main, ...help]; if (!Object.values(MAP).some(v => all.some(n => v[n]))) return null;
  const [a, b] = span(all), box = document.createElement('div'), c = document.createElement('canvas'); box.className = 'anatomy'; c.width = W * 2 + GAP; c.height = b - a; c.setAttribute('role', 'img');
  c.setAttribute('aria-label', `The body from the front and the back. ${words}: ${inWords(main).join(', ').toLowerCase()}${help.length ? `. Less so: ${inWords(help).join(', ').toLowerCase()}` : ''}.`); box.append(c);
  box.ready = getSheet().then(i => { draw(c, i, worked); return true; }).catch(() => { box.remove(); return false; }); return box;
}
