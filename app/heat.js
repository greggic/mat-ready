/*
  The colours of iron, cold to hot. Pure: no page, no clock, no state. The workout, the bell and the buttons all use these.

    heatColour(0..1)   -> '#rrggbb'. 0 cold dark iron, .3 dull red, .45 cherry, .62 red-orange, .8 orange, 1 yellow heat
    textOn(hex)        -> an ink that reads on it, always at least 4.5 to 1. Warm near-black or cream, pure black or white only where those fall short
    contrast(a, b)     -> the ratio, 1 to 21
    mixColour(a, b, t) -> a colour between two, mixed the way the eye sees it
    ROOMS.rest | ash | forge | day -> { field, deep, lift, ink, accent }: the main field, one darker, one lighter, the ink for all three, and a strong colour
*/
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const bytes = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const hex = c => '#' + c.map(x => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, '0')).join('');
const lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
const gam = v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);

/* OKLab, so that the steps between two colours look even and never go muddy */
const toLab = h => {
  const [r, g, b] = bytes(h).map(lin);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
};
const fromLab = ([L, a, b]) => {
  const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
  return hex([4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(v => gam(clamp(v))));
};
export function mixColour(a, b, t) {
  t = clamp(t); if (t === 0) return a; if (t === 1) return b;
  const x = toLab(a), y = toLab(b);
  return fromLab(x.map((v, i) => v + (y[i] - v) * t));
}

const STOPS = [[0, '#1c1a1b'], [.14, '#33191a'], [.3, '#74160f'], [.45, '#ad1f12'], [.62, '#e8421a'], [.8, '#fb7f17'], [.92, '#ffb02a'], [1, '#ffd65a']];
export function heatColour(h) {
  h = clamp(Number(h) || 0);
  let i = 1; while (i < STOPS.length - 1 && h > STOPS[i][0]) i++;
  const [a, A] = STOPS[i - 1], [b, B] = STOPS[i];
  return mixColour(A, B, (h - a) / (b - a));
}

const lum = h => { const [r, g, b] = bytes(h).map(lin); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

export const INK = '#140d0a', CREAM = '#fff4e2';
export function textOn(h) {
  const d = contrast(INK, h), c = contrast(CREAM, h), best = d >= c ? INK : CREAM;
  if (Math.max(d, c) >= 4.5) return best;
  return contrast('#000000', h) >= contrast('#ffffff', h) ? '#000000' : '#ffffff';
}

export const ROOMS = {
  rest: { field: '#8ea3b5', deep: '#6f8699', lift: '#b3c2cf', ink: '#0c1319', accent: '#e8421a' },    // slate blue-grey: the metal cooling
  ash: { field: '#d3cec4', deep: '#b9b2a6', lift: '#e6e2da', ink: '#1b1815', accent: '#8d3a22' },     // pale ash: the mat work at the end
  forge: { field: '#120e0d', deep: '#0a0807', lift: '#241c19', ink: '#fff4e2', accent: '#fb7f17' },   // near-black, lit by the heat: the finish
  day: { field: '#d9dcdd', deep: '#c3c8ca', lift: '#eceeee', ink: '#17191a', accent: '#ad1f12' },     // pale grey daylight: home and marks
};
for (const r of Object.values(ROOMS)) Object.freeze(r);
Object.freeze(ROOMS);
