/* follow.js: the workout screen. A man doing the move, large, for as long as you do it, with the words kept small around him.

   const view = createFollow(el, { reduced, figure: () => figure, inset, onTips, after });      // after: the scene that was up before, if this follows straight on
   view.show(scene);  view.frame(nowMs);  view.tips(element | null);  view.resize(inset);  view.colours();  view.destroy();

   A set      the move, the reps and the weight at the top, him in the middle, a big clock at the bottom
   A rest     the clock is the big thing and he shows what comes next. The last three seconds fill the screen, then GO
   Form tips  one tap: he moves up, the tips come in under him, and the clock runs on in the corner. Nothing stops

   scene is what scene.js makes. It decides nothing about training and keeps no time: every number on it was given to it. */
import { heatColour, mixColour, textOn, ROOMS } from './heat.js';
import { turnable } from './turn.js';

const COUNT = 3, GO = 750, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const make = (cls, into, tag = 'div') => { const e = document.createElement(tag); e.className = cls; into?.append(e); return e; };
const put = (e, words) => { if (e.textContent !== words) e.textContent = words; }, see = (e, on) => { if (e.hidden === on) e.hidden = !on; };
const secondsIn = t => { const m = /^(?:(\d+):)?(\d+)$/.exec(t || ''); return m ? (+m[1] || 0) * 60 + +m[2] : null; };
const COOLED = new Set(['rest', 'ready']);

/** The colour behind everything. Work is hot and rest is cold, so which one it is can be seen from across the room. */
export function groundOf(s) {
  if (s.id === 'done') return heatColour(1); if (s.mode === 'paused') return ROOMS.forge.field; if (s.mode === 'rest') return s.calm ? ROOMS.ash.field : ROOMS.rest.field; if (s.mode === 'cool') return ROOMS.ash.field;
  return heatColour(Math.round(s.heat * 24) / 24);      // in steps, or the figure would be given new clothes several times a second
}

export function createFollow(el, { reduced = false, figure = () => null, inset = {}, onTips = null, after = null, hint = false, onTurn = null } = {}) {
  const root = make('v', el), head = make('v-head', root), tag = make('v-tag', head), name = make('v-name', head, 'h2'), amount = make('v-amt', head), note = make('v-note', head);
  const pic = make('v-pic', root), man = make('v-man', pic), near = make('v-near', pic), turn = make('v-turn', pic); turn.textContent = 'Drag to turn'; turn.hidden = !hint;
  const beat = make('v-beat', pic); beat.hidden = true; make('', beat, 'i').textContent = '♥\uFE0E'; const beats = make('', beat, 'b');      // his heart rate, only in the iPhone app
  const bar = make('v-bar', root), fill = make('', bar, 'i'), foot = make('v-foot', root), time = make('v-time', foot), clock = make('v-clock', time), means = make('v-means', time), side = make('v-side', foot), round = make('v-round', side), lead = make('v-lead', side), next = make('v-next', side);
  const words = make('v-tips', root), flash = make('v-go', root), ruler = make('v-ruler', root, 'span'); bar.setAttribute('aria-hidden', 'true'); flash.setAttribute('aria-hidden', 'true'); ruler.setAttribute('aria-hidden', 'true');
  turnable(man, figure, { mirrored: () => man._m, onTurn: () => { if (!turn.hidden) { turn.hidden = true; onTurn?.(); } } }); man.onclick = () => onTips?.();
  let scene = after, size = { w: 0, h: 0 }, edge = { top: 0, right: 0, bottom: 0, left: 0, ...inset }, ground = '#120e0d', sig = '', who = '', dressed = '', began = 0, clockNow = 0, still = true, redraw = false, open = false, dead = false, goAt = null, held = false, lastClock = '';
  const wide = new Map(), paused = () => scene?.mode === 'paused';

  /* ---------- type that is as big as its place allows ---------- */
  const width = t => { let w = wide.get(t); if (!w) { ruler.textContent = t.replace(/\d/g, '0'); w = Math.max(1, ruler.offsetWidth); wide.set(t, w); } return w; };      // of a hundred-pixel letter
  /** The break of a name across lines that reads biggest in w by h */
  function best(names, w, h, most) { let got = null; for (const lines of names) { const px = Math.min(most, h / lines.length / .84, w / Math.max(...lines.map(width)) * 100); if (!got || px > got.px + 2) got = { px, lines }; } return got || { px: 40, lines: [''] }; }
  const fontsIn = () => { wide.clear(); sig = ''; if (scene) api.show(scene); };
  document.fonts?.addEventListener?.('loadingdone', fontsIn);

  function measure() {
    const w = el.clientWidth, h = el.clientHeight, changed = w !== size.w || h !== size.h; size = { w, h };
    root.style.paddingTop = `${edge.top || 0}px`; root.style.paddingLeft = `${edge.left || 0}px`; root.style.paddingRight = `${edge.right || 0}px`; root.style.paddingBottom = `${edge.bottom || 0}px`; return changed;
  }

  /* ---------- words ---------- */
  function write(n) { name.style.fontSize = n.px.toFixed(1) + 'px'; const k = n.lines.join('|'); if (name._t !== k) { name._t = k; name.replaceChildren(...n.lines.map(t => { const e = make('', null, 'span'); e.textContent = t; return e; })); } }
  function lay(s, s0) {
    const land = size.w > size.h, W = size.w - (edge.left || 0) - (edge.right || 0), H = size.h - (edge.top || 0) - (edge.bottom || 0), col = (land ? W * .52 : W) - 36, cold = COOLED.has(s.mode) && s.id !== 'done', ahead = cold && s.next, left = secondsIn(s.clock);
    const count = cold && !open && !s.change && s0.mode !== 'paused' && left != null && left <= COUNT, told = ahead ? s.next : s, done = s.id === 'done', tight = !!s.note && (land || H < 480);
    root.className = ['v', land ? 'land' : 'up', cold ? 'cold' : '', count ? 'count' : '', open ? 'open' : '', tight ? 'tight' : '', done ? 'done' : '', reduced ? 'calm' : '', s0.mode].join(' ');
    /* one line for all but the longest names: the room is his */
    const n = best(told.names, col, done ? H * .5 : 54, done ? 400 : land && tight ? 40 : 50); write(n);
    put(tag, s0.mode === 'paused' ? 'Paused' : ahead ? s.next.tag || 'Next' : ''); see(tag, !!tag.textContent);
    const parts = told.amount.filter(a => a.role !== 'then' && (a.role !== 'breath' || !ahead)); amount.replaceChildren(...parts.map(a => { const e = make('r-' + a.role, null, 'span'); e.textContent = a.t; return e; })); see(amount, !!parts.length);
    /* resting, his own step's words still matter, such as what to fetch. They are the note */
    put(note, s.note || ''); see(note, !!s.note);
    if (s.mode === 'rest' && s.names[0]?.join(' ') !== 'REST') s = { ...s, clockTag: `${s.names[0].join(' ').toLowerCase().replace(/^./, c => c.toUpperCase())}` };
    put(means, done ? '' : cold && s.mode === 'rest' ? (s.clockTag === 'To go' || s.clockTag === 'Seconds to go' ? 'Rest' : s.clockTag) : s.clockTag);
    see(round, !!s.round && !cold); if (s.round) put(round, `${s.round.label} ${s.round.now}${s.round.of ? ` of ${s.round.of}` : ''}`); see(lead, !!s.lead); put(lead, s.lead || '');
    const strip = !cold && s.showNext && s.next; see(next, !!strip); if (strip) next.replaceChildren(...[s.next.tag && ['b', s.next.tag.replace(/:.*$/, '')], ['span', s.next.names[0].join(' ').toLowerCase().replace(/^./, c => c.toUpperCase())], s.next.amount.length && ['small', s.next.amount.map(a => a.t.toLowerCase().replace(/\b(\d+)kg/g, '$1kg')).join(', ')]].filter(Boolean).map(([t, x]) => { const e = document.createElement(t); e.textContent = x; return e; }));
    see(time, !!s.clock && !done); bar.classList.toggle('cut', s.split != null); if (s.split != null) bar.style.setProperty('--cut', `${((1 - s.split) * 100).toFixed(1)}%`);
    /* what the words above or below it have left */
    const spoken = head.offsetHeight, shape = (cold ? s.clock.replace(/^0:0?/, '') : s.clock) || '0', room = count ? [col, land ? H * .8 : Math.min(H * .62, H - spoken - 40), 700] : cold ? [col, Math.min(H * .32, H - spoken - (land ? 30 : 62 + H * .26)), 300] : [land ? col * .5 : W * .5, land ? Math.min(H * .34, H - spoken - 58) : H * (tight ? .13 : .17), 170];
    clock.style.fontSize = (open ? 40 : Math.max(40, Math.min(room[2], room[1] / .76, room[0] / width(shape) * 100))).toFixed(1) + 'px';
    /* still too much for a small phone lying down: smaller again, rather than on top of each other */
    if (land && !cold && !open && head.offsetHeight + foot.offsetHeight + 8 > H) { root.classList.add('less'); write(best(told.names, col, 30, 34)); clock.style.fontSize = '64px'; }
    if (who) figure()?.resize?.();
  }

  /* ---------- him ---------- */
  function person(s) {
    const f = s.figure, body = f && figure(); see(near, !!f && (f.standIn || !!f.then)); put(near, f?.then ? `After that: ${f.then.toLowerCase()}` : 'The nearest drawing we have');
    if (!body) { if (who) { figure()?.hide(); who = dressed = ''; } return; }
    const now = `${f.id}|${f.mirror}`, back = ground; if (man._m !== f.mirror) { man._m = f.mirror; man.style.transform = f.mirror ? 'scaleX(-1)' : ''; }
    if (who === now && dressed === back) return;
    if (!who) body.mount(man); body.show(f.id, { back, effort: s.heat, from: f.from || 0, again: who !== now }); if (who !== now) began = clockNow - (f.from || 0) * 1000; who = now; dressed = back; redraw = true;
  }

  const api = {
    show(given) {
      if (dead || !given) return; const was = scene; scene = given; if (!size.w) measure(); if (size.w < 40 || size.h < 40) return;
      /* paused, the step underneath stays on screen, held still */
      const s = given.mode === 'paused' && given.was ? { ...given.was, clock: given.clock, lastTen: false } : given, c = COOLED.has(s.mode) ? s.clock.replace(/^0:0?(?=\d)/, '') : s.clock;
      const g = groundOf(given); if (g !== ground) { ground = g; const ink = textOn(g); root.style.backgroundColor = g; root.style.color = ink; root.style.setProperty('--ground', g); root.style.setProperty('--ink', ink); root.style.setProperty('--dim', mixColour(g, ink, .22)); }
      still = given.mode === 'paused' && !open;
      const left = secondsIn(s.clock), k = JSON.stringify([given.mode, s.id, s.key, s.names, s.amount, s.clockTag, s.round, s.showNext, s.next, s.note, s.lead, s.split, c.length, open, COOLED.has(s.mode) && left <= COUNT, size]);
      if (k !== sig) { sig = k; lay(s, given); redraw = true; }
      see(beat, given.beat !== undefined && given.id !== 'done'); if (given.beat !== undefined) put(beats, given.beat == null ? '–' : String(given.beat));
      put(clock, c); fill.style.transform = `scaleX(${clamp(1 - (s.p || 0), 0, 1).toFixed(4)})`; person(s);
      /* each of the last seconds lands with a knock */
      if (s.lastTen && c !== lastClock && !reduced && given.mode !== 'paused') clock.animate?.([{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }); lastClock = c;
      if (was && given.mode !== 'paused' && was.mode !== 'paused' && was.id !== given.id) {
        const hands = x => x.amount?.some(a => a.t === 'OTHER HANDS'), a = was.figure, b = given.figure, swap = !!(a && b && a.id === b.id && !a.ahead && !b.ahead && a.mirror !== b.mirror && !COOLED.has(was.mode) && !COOLED.has(given.mode)) || (was.key === given.key && hands(given) && !hands(was));
        const word = swap ? 'SWAP' : COOLED.has(was.mode) && ['work', 'hold', 'circuit', 'warm'].includes(given.mode) ? 'GO' : null;
        if (word) { put(flash, word); flash.style.fontSize = Math.min(size.h * .7, size.w * .86 / width(word) * 100) + 'px'; goAt = -1; flash.classList.add('on'); } else if (goAt != null) { goAt = null; flash.classList.remove('on'); }
      }
    },
    /** Called on every animation frame. True if it wants another. */
    frame(now) {
      if (dead || !scene) return false; clockNow = now; if (goAt === -1) goAt = now; if (goAt != null && now - goAt > GO) { goAt = null; flash.classList.remove('on'); }
      const body = who && figure(); if (!body) return goAt != null;
      if (still) { held = true; if (redraw || body.stale?.()) { body.resize?.(); body.still?.((now - began) / 1000); redraw = false; } else began += Math.max(0, now - (api._last ?? now)); api._last = now; return goAt != null; }
      if (held) { held = false; body.seek?.((now - began) / 1000); }      // on from where he was held
      api._last = now; redraw = false; return !!body.frame(now) || goAt != null;
    },
    /** Form tips under him, or null to put them away. The clock runs on. */
    tips(e, { same = false } = {}) { open = !!e; const at = words.scrollTop; words.replaceChildren(...(e ? [e] : [])); words.scrollTop = same ? at : 0; sig = ''; if (scene) api.show(scene); },
    get open() { return open; },
    resize(given) { if (dead) return; if (given) edge = { ...edge, ...given }; measure(); sig = ''; if (scene) api.show(scene); },
    settle() {},
    colours: () => ({ bar: ground, ink: textOn(ground), barRight: ground, inkRight: textOn(ground), split: null }),
    /** Who is on screen, for tests */
    who: () => who,
    destroy() { if (dead) return; dead = true; document.fonts?.removeEventListener?.('loadingdone', fontsIn); if (who) figure()?.hide(); root.remove(); scene = null; },
  };
  return api;
}
