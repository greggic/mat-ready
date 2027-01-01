/* The coach's voice and sounds. Plain ES module, no libraries, no look of its own.

   import { createCoach } from './core/voice.js';
   const coach = await createCoach();              // loads voice-lines.json from beside this file
   startButton.onclick = () => coach.unlock();     // must be inside a tap, or iPhones stay silent
   coach.begin();                                  // new session: nothing said twice until the next begin()
   setInterval(() => coach.follow(view), 200);     // tell it where the timer is; it does the rest
   coach.finish();

   With core/engine.js and plan.json there is nothing to translate:
     setInterval(() => coach.follow(viewOf(engine.state(), plan.moves)), 200);
     engine.on('finish', () => coach.finish());   the same for 'end'. After engine.undoEnd() call coach.undoFinish(), never begin()

   Or build the view yourself:
   view = {
     id,                 changes when the timed segment changes. Same id with the time gone back up means he restarted it
     leftMs,             exact milliseconds left. Or left, in seconds: exact is best, whole seconds rounded up are smoothed
     total,              seconds. Leave left and total out for a segment with no clock
     running,            false while paused
     kind,               'prep' | 'warm' | 'work' | 'circuit' | 'rest' | 'cool' ('warmup' is the same as 'warm')
     step,               optional: changes when he taps on to the next move inside one timed block
     move: { id, name, say, reps, metres, seconds, hold, amount, each, kg, kgB, lb, pair, side, cues },
     next: { kind, move },
     round, rounds,
     cues,               seconds at which something else beeps, such as a swap: no halfway sound is added on top
     last                true on the very last segment
   }
   Everything except id, left, total and kind is optional. Say the weight as kg or lb, one of them.

   Call follow(view) with the new segment before hold(): a change of segment cancels any hold.
   coach.hold(30)                  a timed hang, plank or carry inside a segment: clacks, a sound, "let go"
   coach.hold(30, { swap: true })  the same, but tells him to change sides
   A hold stops with a pause and carries on after it. A skip, a restart or the next move cancels it. */

/* ------------------------------------------------------------------ words */

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = n => (Number.isInteger(n) && n >= 0 && n < NUM.length ? NUM[n] : String(n));
const many = (n, one, more = one + 's') => `${word(n)} ${n === 1 ? one : more}`;

export function spokenTime(s) {
  s = Math.round(s);
  if (s < 60) return many(s, 'second');
  const m = Math.floor(s / 60), r = s % 60;
  if (!r) return m === 1 ? 'one minute' : many(m, 'minute');
  if (r === 30) return m === 1 ? 'a minute and a half' : `${word(m)} and a half minutes`;
  return `${many(m, 'minute')} ${r}`;
}

/* "250m" and "30 sec each side" are for reading. This is for hearing. */
export function speakable(t) {
  return String(t)
    .replace(/(\d(?:[\d.]*\d)?)\s*kgs?\b/gi, (_, n) => `${n} ${n === '1' ? 'kilo' : 'kilos'}`)
    .replace(/(\d(?:[\d.]*\d)?)\s*lbs?\b/gi, (_, n) => `${n} ${n === '1' ? 'pound' : 'pounds'}`)
    .replace(/(\d(?:[\d.]*\d)?)\s*km\b/gi, (_, n) => `${n} ${n === '1' ? 'kilometre' : 'kilometres'}`)
    .replace(/(\d(?:[\d.]*\d)?)\s*m\b/g, (_, n) => `${n} ${n === '1' ? 'metre' : 'metres'}`)
    .replace(/(\d+)\s*(?:secs?|s)\b/gi, (_, n) => `${n} ${n === '1' ? 'second' : 'seconds'}`)
    .replace(/(\d+)\s*mins?\b/gi, (_, n) => `${n} ${n === '1' ? 'minute' : 'minutes'}`)
    .replace(/(\d+)\s*[x×]\s*(\d+)/gi, '$1 lots of $2')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/\s+/g, ' ').trim();
}

/* A pair is "the 25 pound pair": "a pair of 10s" is read out as ten seconds */
function spokenWeight({ kg, kgB, lb, pair } = {}) {
  const n = kg || lb, unit = kg ? 'kilo' : 'pound';
  if (!n) return undefined;
  if (typeof n !== 'number') return /[a-z]/i.test(n) ? n : spokenWeight({ [kg ? 'kg' : 'lb']: +n, pair });
  if (pair) return `the ${n} ${unit} pair`;
  if (kg && kgB) return `${kg} and ${kgB} kilos`;
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

const capital = t => t.replace(/(^|[.?!]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase());
const slotsOf = t => [...t.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 ^ t.charCodeAt(i)) >>> 0; return h.toString(36); };
const norm = t => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/* How long a line takes to say at rate 1, before the scheduler corrects it from what it hears.
   Fitted to 327 of these lines spoken by the Mac's Daniel voice: 9 in 10 land within about 15%. */
export function guessSeconds(text) {
  const digits = (text.match(/\d/g) || []).length, stops = (text.match(/[.?!]/g) || []).length, commas = (text.match(/,/g) || []).length;
  return 0.55 + text.length * 0.046 + digits * 0.16 + Math.max(0, stops - 1) * 0.46 + commas * 0.5;
}

/* ------------------------------------------------------------- the script */

/* Picks lines. Inside one session a line is never used twice, and neither is the same finished sentence.
   When a situation runs dry it says nothing: silence beats a parrot. */
export class LineBook {
  constructor(data, { random = Math.random, recent = [] } = {}) {
    this.random = random; this.recent = recent.slice(-240); this.moves = data?.moves || {}; this.names = new Map(); this.ids = new Map();
    this.families = Object.entries(data?.families || {}).map(([k, f]) => ({ key: k, test: new RegExp(f.match, 'i'), lines: this.ready(f.lines) }));
    this.sit = {};
    for (const [k, v] of Object.entries(data?.situations || {})) this.sit[k] = { ...v, lines: this.ready(v.lines) };
    for (const [k, m] of Object.entries(this.moves)) {
      m.ready = this.ready(m.cues || []);
      for (const id of m.ids || []) this.ids.set(norm(id), k);
      for (const a of [k, m.say, ...(m.alias || [])]) if (a && !this.names.has(norm(a))) this.names.set(norm(a), k);
    }
    this.reset();
  }
  ready(lines) { return (lines || []).map(t => ({ t, id: hash(t), slots: slotsOf(t) })); }
  reset() { this.used = new Set(); this.said = new Set(); }
  count() {
    let n = 0;
    for (const s of Object.values(this.sit)) n += s.lines.length;
    for (const m of Object.values(this.moves)) n += m.ready.length;
    for (const f of this.families) n += f.lines.length;
    return n;
  }
  key(move) {
    if (!move) return null;
    for (const a of [move.name, String(move.name || '').replace(/s$/i, '')]) { const k = this.names.get(norm(a)); if (k) return k; }
    return this.ids.get(norm(move.id)) || this.names.get(norm(move.id)) || null;
  }
  /* A variation borrows its parent's cues but keeps its own name: a band pull-up is not announced as a pull-up. */
  sayMove(move) {
    if (move.say) return move.say;
    const k = this.key(move), m = this.moves[k], name = String(move.name || '');
    if (m && (!name || [k, m.say, (m.alias || [])[0]].some(a => norm(a) === norm(name)))) return m.say;
    return /^(Turkish|Romanian|Pallof)/.test(name) ? name : (name.charAt(0).toLowerCase() + name.slice(1)) || String(move.id || '');
  }

  slots(data = {}) {
    const out = {}, m = data.move, put = (k, v) => { if (v !== undefined && v !== null && v !== '') out[k] = speakable(v); };
    if (m) {
      put('move', this.sayMove(m));
      let a = m.amount;
      if (a === undefined) {
        if (m.reps) a = typeof m.reps === 'number' ? many(m.reps, 'rep') : /^\d+$/.test(m.reps) ? many(+m.reps, 'rep') : m.reps;
        else if (m.metres) a = `${m.metres} metres`;
        else if (m.hold || m.seconds) a = spokenTime(m.hold || m.seconds);
        if (a && m.each) a += ' each side';
      }
      put('amount', a);
      if (typeof m.reps === 'number' && !m.each && m.amount === undefined) put('reps', a);     /* reads well before "of" */
      put('kg', spokenWeight(m));
      if (!m.pair) put('load', spokenWeight(m));                                               /* reads well after "at" */
      put('side', m.side);
    }
    if (data.next?.move) put('next', this.sayMove(data.next.move));
    for (const k of ['by', 'time', 'score', 'n']) put(k, data[k]);
    if (data.kg || data.lb) put('kg', spokenWeight(data));
    if (data.round) put('round', word(data.round));
    if (data.rounds) { put('rounds', word(data.rounds)); if (data.round && data.rounds > data.round) { const togo = data.rounds - data.round; if (togo > 1) put('togo', word(togo)); } }
    return out;
  }

  /* fits(text) lets the scheduler ask for something short enough for the gap it has.
     must: slots a line has to use if they are known, such as the weight the first time he meets a move. */
  pick(pool, slots, fits = () => true, must = []) {
    const open = [], need = must.filter(s => s in slots);
    if (need.length) { const got = this.pick(pool.filter(l => need.every(s => l.slots.includes(s) || l.slots.includes({ kg: 'load', amount: 'reps' }[s]))), slots, fits); if (got) return got; }
    for (const l of pool) {
      if (this.used.has(l.id) || l.slots.some(s => !(s in slots))) continue;
      const text = capital(l.t.replace(/\{(\w+)\}/g, (_, k) => slots[k]));
      if (this.said.has(text) || !fits(text)) continue;
      open.push({ id: l.id, text });
    }
    if (!open.length) return null;
    const fresh = open.filter(l => !this.recent.includes(l.id)), from = fresh.length ? fresh : open;
    return from[Math.floor(this.random() * from.length)];
  }
  spend(line) {
    this.used.add(line.id); this.said.add(line.text);
    this.recent = [...this.recent.filter(x => x !== line.id), line.id].slice(-240);
  }

  line(situation, data, fits, must) {
    const slots = this.slots(data), tried = new Set();
    for (let s = situation; s && !tried.has(s); s = this.sit[s]?.then) {
      tried.add(s);
      const own = this.sit[s], got = own && this.pick(own.also ? [...own.lines, ...(this.sit[own.also]?.lines || [])] : own.lines, slots, fits, must);
      if (got) return got;
    }
    return null;
  }
  cue(move, fits) {
    if (!move) return null;
    const slots = this.slots({ move }), k = this.key(move);
    const own = k ? this.moves[k].ready : [];
    const got = this.pick(own, slots, fits) || (!own.length && move.cues && this.pick(this.ready(move.cues.map(c => /[.?!]$/.test(c) ? c : c + '.')), slots, fits));
    if (got) return got;
    if (own.length) return null;
    const name = `${move.id || ''} ${move.name || ''}`, f = this.families.find(f => f.test.test(name));
    return f ? this.pick(f.lines, slots, fits) : null;
  }
}

/* ---------------------------------------------------------- the scheduler */

/* One mouth. Time comes in from outside, so a whole session can be run in a test without waiting.
   A hold is a stretch of time that belongs to something else: the countdown (nobody may talk), or a
   moment that matters more than small talk. A line only starts if it will be over before the next hold. */
export class Scheduler {
  constructor({ now, speaker, onStart, onEnd, onDrop, gap = 0.45, margin = 0.3 }) {
    Object.assign(this, { now, speaker, onStart, onEnd, onDrop, gap, margin });
    this.queue = []; this.holds = new Map(); this.current = null; this.freeAt = 0; this.lastEnd = -1e9; this.n = 0;
    this.pace = 1; this.lag = 0.15;
  }
  seconds(text) { return this.lag + guessSeconds(text) * this.pace / (this.speaker.rate || 1); }
  hold(id, from, to, rank = Infinity) { this.holds.set(id, { from, to, rank }); }
  release(id) { this.holds.delete(id); }
  room(rank, t = this.now()) {
    let r = Infinity;
    for (const [id, h] of this.holds) {
      if (h.to <= t) { this.holds.delete(id); continue; }
      if (h.rank > rank) r = Math.min(r, h.from <= t ? 0 : h.from - t);
    }
    return r;
  }
  /* job: { situation, rank, ttl, delay, breath, scope, pick(fits) }. breath: seconds of quiet it wants first. */
  add(job) {
    const t = this.now(), from = t + (job.delay || 0);
    this.queue.push({ ...job, n: this.n++, from, until: from + (job.ttl ?? 4) });
    this.pump();
  }
  drop(job, why) { this.onDrop?.({ situation: job.situation, why, text: job.text, scope: job.scope }); }
  clear(test = () => true, why = 'cleared') {
    this.queue = this.queue.filter(j => { if (!test(j)) return true; this.drop(j, why); return false; });
  }
  hush(why = 'hushed') {
    const c = this.current;
    if (!c) return;
    this.current = null; this.freeAt = this.now() + 0.12;
    this.speaker.cancel(); this.drop(c, why); this.onEnd?.(c, false);
  }
  pump() {
    const t = this.now();
    this.clear(j => t > j.until, 'stale');
    if (this.current) {
      if (this.room(1e9, t) <= 0) return this.hush('countdown');
      if (t > this.current.limit) return this.hush('stuck');
      return;
    }
    if (t < this.freeAt || !this.queue.length) return;
    const due = this.queue.filter(j => j.from <= t && t >= this.lastEnd + (j.breath || 0)).sort((a, b) => b.rank - a.rank || a.n - b.n);
    if (!due.length) return;
    const job = due[0], room = this.room(job.rank, t) - this.margin;
    if (room <= 0) return;
    const line = job.pick(text => this.seconds(text) <= room);
    if (!line) {
      /* nothing left to say, or nothing short enough: wait only if the wait could help */
      if (room === Infinity) { this.queue.splice(this.queue.indexOf(job), 1); this.drop(job, 'nothing new to say'); this.pump(); }
      return;
    }
    this.queue.splice(this.queue.indexOf(job), 1);
    const guess = this.seconds(line.text), c = this.current = { ...job, ...line, at: t, began: null, guess, limit: t + guess * 2 + 2.5 };
    this.onStart?.(c);
    this.speaker.speak(line.text, {
      start: () => { if (this.current !== c) return; c.began = this.now(); this.lag += (Math.min(1.5, c.began - c.at) - this.lag) * 0.3; },
      end: ok => {
        if (this.current !== c) return;
        const e = this.now(); this.current = null; this.lastEnd = e; this.freeAt = e + this.gap;
        if (ok && c.began !== null && e - c.began > 0.25) {
          const seen = (e - c.began) * (this.speaker.rate || 1) / guessSeconds(c.text);
          this.pace += (Math.max(0.5, Math.min(2, seen)) - this.pace) * 0.35;
        }
        if (!ok) this.drop(c, 'voice failed');
        this.onEnd?.(c, ok); this.pump();
      }
    });
  }
}

/* -------------------------------------------------------------- the voice */

const JOKES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|princess|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const ROBOTS = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
const LIKED = [/^jamie/i, /^serena/i, /^daniel/i, /^kate/i, /^oliver/i, /^stephanie/i, /^malcolm/i, /^arthur/i, /^martha/i, /^(sonia|ryan|libby|thomas|hazel|george|susan)/i];

/* Higher is better, null means never. Voices that send the words over the internet are left out unless
   asked for: they fail without a signal, start late, and his training is nobody else's business. */
export function scoreVoice(v, { online = false } = {}) {
  const lang = String(v.lang || '').replace('_', '-').toLowerCase(), name = String(v.name || '').replace(/^(microsoft|google)\s+/i, '');
  if (!lang.startsWith('en') || JOKES.test(name)) return null;
  if (v.localService === false && !online) return null;
  let s = lang.startsWith('en-gb') ? 100 : lang.startsWith('en-ie') ? 60 : /^en-(au|nz|za)/.test(lang) ? 45 : 25;
  const tag = `${name} ${v.voiceURI || ''}`;
  if (/premium/i.test(tag)) s += 40; else if (/enhanced|natural|neural/i.test(tag)) s += 30; else if (/siri/i.test(tag)) s += 25;
  if (/compact/i.test(tag)) s -= 5;
  if (ROBOTS.test(name)) s -= 55;
  const i = LIKED.findIndex(r => r.test(name)); if (i >= 0) s += 12 - i;
  if (v.localService === false) s -= 20;
  return s;
}
export function rankVoices(list, opts) {
  return [...list].map(v => ({ v, s: scoreVoice(v, opts) })).filter(x => x.s !== null).sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name)).map(x => x.v);
}

class Speaker {
  constructor({ rate = 0.98, pitch = 0.96, volume = 1, voiceURI = null, online = false } = {}) {
    Object.assign(this, { rate, pitch, volume, voiceURI, online });
    this.synth = globalThis.speechSynthesis || null; this.bad = new Set(); this.voices = []; this.voice = null; this.misses = 0; this.live = null; this.muted = false;
    this.look = () => { try { this.voices = rankVoices(this.synth.getVoices(), { online: this.online }); } catch { this.voices = []; } this.choose(); };
    if (this.synth) { this.look(); this.synth.addEventListener?.('voiceschanged', this.look); }
  }
  /* Safari can take a moment, and does not always say when it is done */
  async wait(ms = 1500) { const end = Date.now() + ms; while (this.synth && !this.voices.length && Date.now() < end) { await new Promise(r => setTimeout(r, 100)); this.look(); } return this.voices; }
  choose(uri = this.voiceURI) {
    this.voiceURI = uri;
    const ok = this.voices.filter(v => !this.bad.has(v.voiceURI));
    this.voice = ok.find(v => v.voiceURI === uri) || ok[0] || null;
    return this.voice;
  }
  get ready() { return !!(this.synth && this.voice); }
  unlock() {
    if (this.bad.size) { this.bad.clear(); this.choose(); }              /* a fresh tap is a fresh chance */
    if (!this.synth || this.primed) return;
    this.primed = true;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.rate = 2; if (this.voice) u.voice = this.voice; this.synth.speak(u); } catch { /* nothing to unlock */ }
  }
  speak(text, { start, end }) {
    if (!this.ready) return void setTimeout(() => end(false), 0);
    const u = new SpeechSynthesisUtterance(text), me = this.live = { u };
    u.voice = this.voice; u.lang = this.voice.lang; u.rate = this.rate; u.pitch = this.pitch; u.volume = this.volume;
    const done = ok => {
      if (me.over) return; me.over = true; clearTimeout(me.w); if (this.live === me) this.live = null;
      if (ok) this.misses = 0;
      else if (!me.cut && ++this.misses >= 2) { this.bad.add(this.voice?.voiceURI); this.misses = 0; this.choose(); }
      end(ok);
    };
    u.onstart = () => { this.muted = false; me.on = true; clearTimeout(me.w); start(); };
    u.onend = () => {
      if (me.on || me.over) return done(!!me.on);
      /* ended without starting: the tab is muted, which is not the voice's fault. Keep the timing and the words on screen. */
      this.muted = true; clearTimeout(me.w); me.w = setTimeout(() => { me.on = true; done(true); }, guessSeconds(text) * 1000);
    };
    u.onerror = e => done(e?.error === 'interrupted' || e?.error === 'canceled' ? !!me.on : false);
    const go = () => {
      if (me.over || me.cut) return;
      try { if (this.synth.paused) this.synth.resume(); this.synth.speak(u); } catch { return done(false); }
      me.w = setTimeout(() => { if (!me.on) { try { this.synth.cancel(); } catch { /* gone */ } done(false); } }, 2500);
    };
    /* Safari swallows a line spoken in the same breath as a cancel */
    const since = performance.now() - (this.cutAt || -1e4);
    if (since < 80) setTimeout(go, 80 - since); else go();
  }
  cancel() {
    const me = this.live; this.live = null; this.cutAt = performance.now();
    if (me) { me.cut = true; me.over = true; clearTimeout(me.w); }
    try { this.synth?.cancel(); } catch { /* gone */ }
  }
}

/* ------------------------------------------------------------- the sounds */

/* Each recipe builds nodes into `out` starting at time t and returns how long it lasts. They take any
   audio context, so the tests can render them to numbers. Tuned for a phone speaker, which gives almost
   nothing below 400Hz: the weight sits between 500Hz and 3kHz, with little above 5kHz where harsh lives. */
const env = (p, t, peak, attack, decay) => { p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + attack); p.setTargetAtTime(0, t + attack, decay / 5); p.setValueAtTime(0, t + attack + decay * 1.5); };
function tone(c, out, t, f, peak, attack, decay, { type = 'sine', bend = 0, detune = 0 } = {}) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.detune.value = detune; o.frequency.setValueAtTime(f * (1 + bend), t);
  if (bend) o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
  env(g.gain, t, peak, attack, decay); o.connect(g).connect(out); o.start(t); o.stop(t + attack + decay * 1.5 + 0.02);
  return o;
}
const NOISE = new WeakMap();
function noise(c) {
  if (NOISE.has(c)) return NOISE.get(c);
  const n = Math.floor(c.sampleRate * 3), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let a = 0, e = 0, f = 0;                                                  /* pink-ish: easier on the ear than white */
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; a = 0.997 * a + 0.0296 * w; e = 0.985 * e + 0.0326 * w; f = 0.95 * f + 0.0563 * w; d[i] = (a + e + f + w * 0.12) * 1.1; }
  NOISE.set(c, b); return b;
}
function hiss(c, out, t, dur, { from, to = from, q = 1, type = 'bandpass', shape }) {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noise(c); s.loop = true; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  shape(g.gain); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
}
const wood = (c, out, t, f, peak) => {
  tone(c, out, t, f, peak, 0.0015, 0.1, { bend: 0.18 });
  tone(c, out, t, f * 1.72, peak * 0.55, 0.0015, 0.05, { bend: 0.1 });
  tone(c, out, t, f * 2.6, peak * 0.16, 0.001, 0.025);
  hiss(c, out, t, 0.02, { from: 2400, q: 0.8, shape: g => env(g, t, peak * 0.8, 0.001, 0.014) });
};
const strike = (c, out, t, f, peak, long) => {
  /* ratio, level, length: the uneven overtones are what make it metal and not a doorbell */
  for (const [r, l, d] of [[0.5, 0.30, 1], [1, 0.62, 0.9], [1.004, 0.3, 0.8], [1.19, 0.26, 0.62], [1.71, 0.24, 0.5], [2, 0.34, 0.42], [2.74, 0.2, 0.28], [3.0, 0.11, 0.2], [4.07, 0.06, 0.12]])
    tone(c, out, t, f * r, peak * l, 0.0025, long * d);
  hiss(c, out, t, 0.03, { from: 2800, q: 0.7, shape: g => env(g, t, peak * 0.5, 0.001, 0.02) });
};
const warm = (c, out, t, f, peak, long, attack = 0.07) => {
  /* overtones carry the note on a small speaker; the ear fills in the low one underneath */
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.setValueAtTime(f * 9, t); lp.frequency.exponentialRampToValueAtTime(f * 4, t + long * 0.7); lp.connect(out);
  for (const [r, l, d] of [[1, 0.38, 1], [2, 0.46, 0.9], [3, 0.36, 0.75], [4, 0.2, 0.55], [5, 0.08, 0.35]]) {
    tone(c, lp, t, f * r, peak * l, attack, long * d, { detune: -3 });
    tone(c, lp, t, f * r, peak * l * 0.6, attack * 1.3, long * d, { detune: 4 });
  }
};
export const RECIPES = {
  tap: (c, o, t) => (wood(c, o, t, 760, 0.4), 0.15),
  clack: (c, o, t) => (wood(c, o, t, 980, 0.85), 0.2),
  clacklast: (c, o, t) => (wood(c, o, t, 1240, 0.95), 0.2),
  clapper: (c, o, t) => (wood(c, o, t, 980, 0.85), wood(c, o, t + 0.13, 980, 0.95), 0.35),
  mark: (c, o, t) => (tone(c, o, t, 784, 0.3, 0.006, 0.5), tone(c, o, t, 1568, 0.14, 0.006, 0.3), tone(c, o, t + 0.14, 1047, 0.32, 0.006, 0.7), tone(c, o, t + 0.14, 2094, 0.13, 0.006, 0.4), 1.2),
  bell: (c, o, t) => (strike(c, o, t, 830, 0.62, 1.9), 2.9),
  rest: (c, o, t) => (strike(c, o, t, 740, 0.4, 1.1), strike(c, o, t + 0.24, 554, 0.46, 1.6), 2.7),
  finish: (c, o, t) => (strike(c, o, t, 830, 0.5, 1.2), strike(c, o, t + 0.42, 830, 0.5, 1.2), strike(c, o, t + 0.84, 830, 0.6, 2.6), 4.8),
  low: (c, o, t, { step = 0 } = {}) => (warm(c, o, t, [220, 196, 247, 165, 185][step % 5], 0.5, 2.6), 4.2),
  settle: (c, o, t) => ([165, 247, 330].forEach((f, i) => warm(c, o, t + i * 0.28, f, 0.34, 3.2, 0.09)), 5.7),
  breathin: (c, o, t, { seconds = 4 } = {}) => {
    hiss(c, o, t, seconds, { from: 520, to: 1500, q: 1.1, shape: g => { g.setValueAtTime(0, t); g.linearRampToValueAtTime(0.75, t + seconds * 0.7); g.linearRampToValueAtTime(0, t + seconds); } }); return seconds;
  },
  breathout: (c, o, t, { seconds = 6 } = {}) => {
    hiss(c, o, t, seconds, { from: 1250, to: 400, q: 0.9, shape: g => { g.setValueAtTime(0, t); g.linearRampToValueAtTime(0.85, t + seconds * 0.16); g.setTargetAtTime(0, t + seconds * 0.25, seconds * 0.24); g.linearRampToValueAtTime(0, t + seconds); } }); return seconds;
  }
};

/* Sounds go through a bus that dips while he is being spoken to, then a limiter so nothing ever cracks. */
export function buildMixer(c, volume = 1) {
  const bus = c.createGain(), master = c.createGain(), limit = c.createDynamicsCompressor(), out = c.createGain();
  master.gain.value = volume; limit.threshold.value = -9; limit.knee.value = 6; limit.ratio.value = 10; limit.attack.value = 0.002; limit.release.value = 0.12;
  out.gain.value = 0.82;                    /* browsers turn a limiter's output up by themselves: this takes it back under clipping */
  bus.connect(master).connect(limit).connect(out).connect(c.destination);
  return { bus, master, limit, out };
}

export class Sounds {
  constructor({ volume = 1 } = {}) { this.volume = volume; this.c = null; this.on = true; this.live = new Set(); this.isDucked = false; this.log = null; }
  get ready() { return this.c?.state === 'running'; }
  async unlock() {
    const C = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!C) return false;
    if (!this.c || this.c.state === 'closed') { this.c = new C({ latencyHint: 'interactive' }); Object.assign(this, buildMixer(this.c, this.volume)); }
    const b = this.c.createBufferSource(); b.buffer = this.c.createBuffer(1, 1, this.c.sampleRate); b.connect(this.c.destination); b.start();
    if (this.c.state !== 'running') await Promise.race([this.c.resume().catch(() => {}), new Promise(r => setTimeout(r, 1200))]);
    return this.ready;
  }
  setVolume(v) { this.volume = v; if (this.c) this.master.gain.setTargetAtTime(v, this.c.currentTime, 0.02); }
  duck(on) {
    this.isDucked = on; if (!this.c) return;
    const g = this.bus.gain, t = this.c.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(on ? 0.28 : 1, t, on ? 0.04 : 0.18);
  }
  /* wait is seconds from now. Returns a handle with stop(), or null if there is nothing to hear it on. */
  play(name, { wait = 0, gain = 1, ...opts } = {}) {
    if (!this.on || !RECIPES[name]) return null;
    if (!this.ready) {
      /* a sound that could not play when it was due is dropped, never saved up */
      if (this.c && wait < 0.05) { const asked = performance.now(); this.c.resume().then(() => performance.now() - asked < 300 && this.play(name, { wait, gain, ...opts })).catch(() => {}); }
      return null;
    }
    const t = this.c.currentTime + Math.max(0.004, wait), v = this.c.createGain();
    v.gain.value = gain; v.connect(this.bus);
    const long = RECIPES[name](this.c, v, t, opts), h = {
      name, at: t, ends: t + long,
      stop: () => { if (!this.live.delete(h)) return; clearTimeout(h.w); const n = this.c.currentTime; v.gain.cancelScheduledValues(n); v.gain.setTargetAtTime(0, n, 0.012); setTimeout(() => v.disconnect(), 120); }
    };
    this.live.add(h); this.log?.(name, t);
    h.w = setTimeout(() => { if (this.live.delete(h)) v.disconnect(); }, (Math.max(0, wait) + long + 0.4) * 1000);
    return h;
  }
  stop() { for (const h of [...this.live]) h.stop(); }
  /* Slow breathing to follow by ear. No holds: he should never be told to hold his breath. */
  breathe({ inFor = 4, outFor = 6, gain = 1 } = {}) {
    let w, h, off = false;
    const turn = way => { if (off) return; const s = way ? inFor : outFor; h = this.play(way ? 'breathin' : 'breathout', { seconds: s, gain }); w = setTimeout(() => turn(!way), s * 1000); };
    turn(true);
    return () => { off = true; clearTimeout(w); h?.stop(); };
  }
}

/* -------------------------------------------------------------- the coach */

export const LEVELS = ['full', 'few', 'sounds', 'silent'];
export const LEVEL_NAMES = { full: 'Full', few: 'Few words', sounds: 'Sounds only', silent: 'Silent' };
const FEW = new Set(['countIn', 'introLoad', 'introBody', 'introSide', 'introCool', 'introCoolSide', 'introWarm', 'introAgain', 'ten', 'tenPlain', 'tenSet', 'tenCalm', 'restTen', 'restEasy', 'best', 'rest', 'lastRound', 'finish', 'coolDown', 'ease', 'holdEnd', 'holdSwap']);
const COUNT = 3;                    /* clacks at 3, 2, 1 */
const QUIET = COUNT + 0.55;         /* silence starts this long before the bell */
const AFTER = 0.65;                 /* and lasts this long after it, so the bell gets its moment */
const NEAR = 0.35;                  /* a bell due this soon counts as this change's own bell. Any later and he skipped */
const KINDS = { prep: 'prep', countin: 'prep', warm: 'warmup', warmup: 'warmup', work: 'work', circuit: 'work', test: 'work', rest: 'rest', cool: 'cool', cooldown: 'cool', pilates: 'cool' };
/* Moves done by staying put, and moves with a bell overhead, where nobody should be hurried */
const STILL = new Set(['hang', 'plank', 'sideplank', 'hollow', 'bearhold', 'support', 'heavyhold', 'carry', 'farmer', 'rack', 'balance', 'roller', 'onelegstand', 'oneleg']);
const CAREFUL = new Set(['tgu', 'halfgetup', 'ohp', 'halfkneel', 'overheadcarry', 'bottomsup']);
const isIntro = s => /^(intro|countIn$)/.test(s || '');

/* What core/engine.js knows, as a view. moves is plan.moves, or any { id: { name, cues } }. */
export function viewOf(state, moves = {}) {
  const s = state?.segment; if (!s) return null;
  const c = state.circuit, now = c ? c.items[c.item] : s, r = /\bRound (\d+) of (\d+)/i.exec(s.text || '');
  const move = x => {
    if (!x?.move) return undefined;
    const { reps, metres, each, kg, kgB, lb, pair, hold, seconds } = x, side = /^\s*(left|right)\b/i.exec(x.text || '')?.[1].toLowerCase(), m = moves[x.move] || {};
    return { id: x.move, name: m.name, cues: m.cues, reps: reps || undefined, metres, each: !!each && !side, kg, kgB, lb, pair, hold, seconds: x.items || x === s || x === state.next ? undefined : seconds, side };
  };
  const n = state.next;
  return {
    id: s.id, kind: s.kind, total: s.seconds ?? undefined, leftMs: state.leftMs ?? undefined, running: state.status === 'running',
    step: c ? c.rounds * c.items.length + c.item : undefined, move: move(now), next: n ? { kind: n.kind, move: move(n.items ? n.items[0] : n) } : undefined,
    round: c ? c.rounds + 1 : r ? +r[1] : undefined, rounds: c ? c.target ?? undefined : r ? +r[2] : undefined, cues: s.cues?.length ? s.cues : undefined, last: !n
  };
}

export class Coach {
  constructor({ lines = null, level = 'full', storage = globalThis.localStorage, key = 'matready.voice', random, now, speaker, sounds, onLine, onSound, onDrop, onLevel, captions = false, clacks = true, auto = true, ...voice } = {}) {
    this.storage = storage; this.key = key; this.captions = captions; this.clacks = clacks;
    Object.assign(this, { onLine, onSound, onDrop, onLevel });
    let saved = {}; try { saved = JSON.parse(storage?.getItem(key)) || {}; } catch { /* first time, or private browsing */ }
    this.level = LEVELS.includes(saved.level) ? saved.level : level;
    this.book = new LineBook(lines, { random, recent: Array.isArray(saved.recent) ? saved.recent : [] });
    this.now = now || (() => performance.now() / 1000);
    this.speaker = speaker || new Speaker({ ...voice, voiceURI: saved.voiceURI ?? voice.voiceURI ?? null, volume: saved.voiceVolume ?? voice.volume ?? 1 });
    this.sounds = sounds || new Sounds({ volume: saved.soundVolume ?? 1 });
    this.sounds.on = this.level !== 'silent';
    this.mouth = {
      get rate() { return this.of.rate; }, of: this.speaker,
      speak: (text, cb) => this.talks ? this.speaker.speak(text, cb) : this.caption(text, cb),
      cancel: () => { clearTimeout(this.capW); if (this.talks || this.speaker.live) this.speaker.cancel(); }
    };
    this.line = new Scheduler({
      now: this.now, speaker: this.mouth,
      onStart: c => { this.book.spend(c); if (this.talks) this.sounds.duck(true); this.onLine?.({ text: c.text, situation: c.situation, spoken: this.talks && !this.speaker.muted, seconds: c.guess }); },
      onEnd: (c, ok) => { if (isIntro(c.situation) && c.scope === this.pending) this.pending = null; if (ok) c.said?.(); this.sounds.duck(false); this.onLine?.(null); },
      onDrop: d => { if (isIntro(d.situation) && d.scope === this.pending) this.pending = null; this.onDrop?.(d); }
    });
    this.begin(false);
    if (auto && typeof setInterval === 'function') {
      this.w = setInterval(() => this.line.pump(), 60);
      this.seen = () => { if (document.hidden) { this.unplan(); this.hushHold(); this.line.clear(undefined, 'phone away'); this.line.hush('phone away'); this.save(); } else Promise.resolve(this.sounds.c?.resume?.()).catch(() => {}).then(() => { if (!document.hidden) this.layHold(); }); };
      globalThis.document?.addEventListener('visibilitychange', this.seen);
    }
  }
  destroy() { clearInterval(this.w); globalThis.document?.removeEventListener('visibilitychange', this.seen); this.quiet(); this.sounds.c?.close?.(); }

  /* settings */
  save() { try { this.storage?.setItem(this.key, JSON.stringify({ level: this.level, voiceURI: this.speaker.voiceURI, voiceVolume: this.speaker.volume, soundVolume: this.sounds.volume, recent: this.book.recent })); } catch { /* full or refused: carry on */ } }
  get talks() { return (this.level === 'full' || this.level === 'few') && this.speaker.ready; }
  setLevel(l) {
    if (!LEVELS.includes(l)) return this.level;
    this.level = l; this.sounds.on = l !== 'silent';
    if (l === 'silent') { this.unplan(); this.sounds.stop(); this.breath?.(); this.breath = null; }
    if (l === 'silent' || l === 'sounds') { this.line.clear(undefined, 'level'); this.line.hush('level'); }
    if (l === 'few') this.line.clear(j => !FEW.has(j.situation), 'level');
    if (this.held && !this.held.frozen) { this.hushHold(); this.layHold(); }
    this.save(); this.onLevel?.(l); return l;
  }
  nextLevel() { return this.setLevel(LEVELS[(LEVELS.indexOf(this.level) + 1) % LEVELS.length]); }
  voices() { return this.speaker.voices || []; }
  setVoice(uri) { this.speaker.bad?.delete(uri); const v = this.speaker.choose(uri); this.line.pace = 1; this.save(); return v; }
  setVolume({ voice, sounds }) { if (voice !== undefined) this.speaker.volume = voice; if (sounds !== undefined) this.sounds.setVolume(sounds); this.save(); }
  status() { return { level: this.level, voice: this.speaker.voice?.name || null, sound: this.sounds.c?.state || 'locked', muted: !!this.speaker.muted, lines: this.book.count() }; }

  /* Call inside a tap. iPhones refuse sound and speech until then. */
  async unlock() { this.speaker.unlock?.(); return this.sounds.unlock?.(); }

  begin(save = true) {
    this.unplan(); this.dropHold(); this.line?.clear(undefined, 'new session'); this.line?.hush('new session'); this.line?.holds.clear();
    this.breath?.(); this.breath = null; this.book.reset(); this.met = new Map(); this.pending = null; this.round = undefined; this.v = null; this.cool = 0; this.over = false; if (save) this.save();
  }
  quiet() { this.unplan(); this.dropHold(); this.line.clear(); this.line.hush(); this.line.holds.clear(); this.sounds.stop?.(); this.breath?.(); this.breath = null; }
  caption(text, { start, end }) { start(); this.capW = setTimeout(() => end(true), guessSeconds(text) * 1000); }

  /* Say something by situation. Returns false if this level leaves it out. */
  say(situation, data = {}, { delay = 0, ttl, rank, scope, breath, must, said } = {}) {
    const s = this.book.sit[situation] || {}, quiet = this.level === 'sounds' || this.level === 'silent';
    if (quiet ? !this.captions : !this.speaker.ready && !this.captions) return false;
    if (this.level === 'few' && !FEW.has(situation)) return false;
    const pick = situation === 'cue' ? fits => this.book.cue(data.move, fits) : fits => this.book.line(situation, data, fits, must);
    this.line.add({ situation, rank: rank ?? s.rank ?? 1, ttl: ttl ?? s.ttl ?? 4, delay, scope, breath, pick, said });
    return true;
  }
  play(name, opts) { const h = this.sounds.play(name, opts); this.onSound?.({ name, wait: opts?.wait || 0, played: !!h }); return h; }

  /* The countdown is laid down on the audio clock ahead of time, so it lands on the beat however busy the page is. */
  plan(id, left, ending, soft) {
    const now = this.now(), end = now + left, old = this.planned;
    if (old && old.id === id && Math.abs(old.end - end) < 0.07) return;
    /* the end has shifted a little: lay it again, but nothing that has already sounded sounds twice */
    const gone = old && old.id === id ? old.notes.filter(x => x.at <= now) : [], due = n => old && old.id === id && old.notes.some(x => x.n === n && x.at > now);
    this.unplan();
    const p = this.planned = { id, end, notes: gone }, add = (n, name, opts) => { if (!gone.some(x => x.n === n)) p.notes.push({ n, at: now + opts.wait, h: this.play(name, opts) }); };
    if (!soft && this.clacks) for (let n = COUNT; n >= 1; n--) if (left - n > (due(n) ? -0.4 : -0.02)) add(n, n === 1 ? 'clacklast' : 'clack', { wait: Math.max(0, left - n), gain: this.warmGain });
    if (ending) add(0, ending, { wait: left, step: this.cool });
  }
  unplan() { const p = this.planned; this.planned = null; this.stopNotes(p?.notes); }
  stopNotes(notes) { const t = this.now(); for (const x of notes || []) if (x.at > t) x.h?.stop(); }
  /* Did the bell for this moment ring by itself? If it is still some way off, he skipped, and it must not ring. */
  landed(late) { const p = this.planned, by = p ? this.now() - p.end : NaN; return by > -NEAR && by < late; }

  /* A hold inside a segment, such as a 20 second hang or a 30 second carry. Returns a cancel. */
  hold(seconds, { ending = 'rest', swap = false } = {}) {
    this.dropHold();
    const h = this.held = { id: 'hold' + this.now(), left: seconds, end: 0, ending, swap, frozen: true, notes: [] };
    if (!this.v || this.v.running) this.thawHold();
    return () => { if (this.held === h) this.dropHold(); };
  }
  layHold() {
    const h = this.held; if (!h || h.frozen || h.notes.length) return;
    const now = this.now(), left = h.end - now, add = (at, name) => h.notes.push({ at: now + at, h: this.play(name, { wait: at }) });
    if (left <= 0) return;
    if (this.clacks) for (let n = COUNT; n >= 1; n--) if (left - n > -0.02) add(left - n, n === 1 ? 'clacklast' : 'clack');
    add(left, h.ending);
  }
  hushHold() { const h = this.held; if (h) { this.stopNotes(h.notes); h.notes = []; } }
  freezeHold() {
    const h = this.held; if (!h || h.frozen) return;
    h.left = h.end - this.now(); if (h.left <= 0) return this.dropHold();
    h.frozen = true; this.hushHold(); this.line.release(h.id); this.line.clear(j => j.scope === h.id, 'paused');
  }
  thawHold() {
    const h = this.held; if (!h || !h.frozen) return;
    h.frozen = false; h.end = this.now() + h.left; this.guardHold(); this.layHold();
    this.say(h.swap ? 'holdSwap' : 'holdEnd', {}, { delay: h.left + AFTER, ttl: 3, scope: h.id });
  }
  guardHold() { const h = this.held; if (h && !h.frozen) this.line.hold(h.id, h.end - QUIET, h.end + AFTER); }
  dropHold() {
    const h = this.held; this.held = null; if (!h) return;
    this.stopNotes(h.notes); this.line.release(h.id); this.line.clear(j => j.scope === h.id, 'hold cancelled');
  }

  /* What he is probably doing late in this segment, so nothing said then is wrong for it.
     flow: moving throughout. set: some reps, then rest. part: a timed hold, then rest. calm: a bell overhead. plain: anything else. */
  shape(v, m) {
    if (!m || v.kind !== 'work') return 'plain';
    const k = this.book.key(m), said = String(m.amount ?? ''), secs = m.hold || m.seconds || +(/(\d+)\s*(?:secs?|seconds?|s)\b/i.exec(said)?.[1] || 0), one = v.step === undefined;
    const careful = CAREFUL.has(k), reps = !!(m.reps || m.metres || /\breps?\b/i.test(said));
    if (one && secs && secs * (m.each || /each|per side/i.test(said) ? 2 : 1) < v.total - 5) return 'part';
    if (careful) return 'calm';
    if (one && reps) return 'set';
    return m.kg || m.lb || secs && secs < v.total - 5 || STILL.has(k) ? 'plain' : 'flow';
  }

  introFor(v, m, again) {
    if (v.kind === 'cool') return m.side ? 'introCoolSide' : 'introCool';
    if (v.kind === 'warmup') return 'introWarm';
    if (m.side) return 'introSide';
    if (again) return 'introAgain';
    return m.kg || m.lb ? 'introLoad' : 'introBody';
  }

  /* Whatever the app sends, made safe: one name for each kind, and seconds that do not jump about */
  tidy(view) {
    const t = this.now(), was = this.v, v = { running: true, ...view, at: t }, exact = Number.isFinite(view.leftMs);
    const kind = k => KINDS[String(k ?? 'work').toLowerCase().replace(/[^a-z]/g, '')] || 'work';
    v.kind = kind(view.kind); if (view.next) v.next = { ...view.next, kind: kind(view.next.kind) };
    v.left = exact ? view.leftMs / 1000 : view.left ?? Infinity;
    if (typeof v.left !== 'number' || Number.isNaN(v.left)) return null;
    const same = was && was.id === v.id;
    v.total = view.total ?? (same ? was.total : v.left);
    v.expect = same ? (was.running ? was.left - (t - was.at) : was.left) : null;
    /* Whole seconds, rounded up, say only that the truth is within the second below. Our own clock knows where. */
    if (same && !exact && Number.isInteger(v.left) && v.left > 0 && v.expect > v.left - 1.5 && v.expect < v.left + 0.5) v.left = Math.min(v.left, Math.max(v.left - 1, v.expect));
    return v;
  }

  follow(view) {
    if (!view || view.id === undefined || this.over) return;
    const was = this.v, v = this.tidy(view); if (!v) return;
    const t = this.now(), end = t + v.left, m = v.move, scope = v.id + '|' + (v.step ?? '');
    const back = v.expect !== null && v.left - v.expect > 1.5, again = back && v.left > v.total - 3;     /* time went back up: a restart, or a rewind */
    const moved = !was || was.id !== v.id || again, stepped = moved || was.step !== v.step, resumed = was && !was.running && v.running;
    this.v = v;
    if (!v.running) {
      const owed = stepped || was.owed || this.pending === scope;       /* an intro he never heard the end of */
      if (!was || was.running || stepped || back) { this.unplan(); this.line.clear(undefined, 'paused'); this.line.hush('paused'); this.line.holds.clear(); }
      if (stepped || back) this.dropHold(); else this.freezeHold();
      v.owed = owed; return;
    }
    const fresh = stepped || was?.owed;
    if (moved) {
      const landed = !again && this.landed(1.2);
      if (!landed) this.unplan(); this.planned = null;
      this.dropHold();
      this.line.clear(j => again || (j.scope !== scope && j.situation !== 'finish'), 'moved on');
      if (!landed) this.line.hush('moved on');
      this.line.holds.clear();
      if (v.kind === 'cool' && !again) this.cool++;
      if (!landed && v.kind !== 'prep') this.play(v.kind === 'cool' ? 'low' : v.kind === 'rest' ? 'rest' : 'bell', { step: this.cool });
    } else if (stepped) {
      this.dropHold();
      this.line.clear(j => j.scope !== undefined && j.scope !== scope, 'moved on'); this.line.hush('moved on');
      this.play('tap');
    } else if (back) {
      this.unplan(); this.dropHold(); this.line.clear(undefined, 'went back'); this.line.hush('went back'); this.line.holds.clear();
    }
    this.warmGain = v.kind === 'warmup' ? 0.65 : 1;

    /* whose time is it: refreshed every call, so pausing or skipping never leaves an old one behind */
    const soft = v.kind === 'cool' || (v.kind === 'rest' && v.next?.kind === 'cool' && v.total <= 10), big = !soft && v.total >= 30, shape = this.shape(v, m);
    /* no halfway while a timed hold has its own sounds, or he would take it for the end of the hold */
    const mid = !soft && v.kind !== 'rest' && v.kind !== 'prep' && v.total >= 90 && v.total < Infinity && shape !== 'part' && !v.cues?.length && !this.held;
    this.line.hold('end', end - (soft ? 0.5 : QUIET), end + AFTER);
    if (moved) this.line.hold('bell', t, t + AFTER);
    if (big && v.left > 10) this.line.hold('ten', end - 10.1, end - 7.5, 4); else this.line.release('ten');
    if (mid && v.left > v.total / 2) this.line.hold('half', end - v.total / 2 - 0.1, end - v.total / 2 + 2, 2); else this.line.release('half');
    if (resumed) this.thawHold(); else if (this.held && !this.held.frozen && this.now() > this.held.end + AFTER + 3) this.held = null;

    if (fresh) this.arrive(v, was, scope, moved);
    else if (resumed || back) this.say('resume', {}, { ttl: 2, scope });

    /* a mark only counts if the clock has just gone past it: after a locked phone, nothing is read out late */
    const passed = x => was && !moved && was.running && was.left > x && v.left <= x && x - v.left < 1.5;
    const next = v.next?.kind === 'rest' && v.kind !== 'rest' ? undefined : v.next;                       /* "ten, then set up" helps nobody */
    if (big && passed(10)) { this.play('clapper', { gain: this.warmGain * 0.8 }); this.say(v.kind === 'rest' ? 'restTen' : { flow: 'ten', set: 'tenSet', part: 'tenSet', calm: 'tenCalm' }[shape] || 'tenPlain', { move: m, next }, { delay: 0.35, ttl: 1.4, scope }); }
    if (mid && passed(v.total / 2)) { this.play('mark', { gain: 0.8 }); this.say({ flow: 'halfMove', set: 'halfSet', calm: 'halfSet' }[shape] || 'halfway', { move: m, time: spokenTime(v.total / 2) }, { delay: 0.5, ttl: 3.5, scope }); }
    if (v.total >= 480 && shape === 'flow' && v.step === undefined && v.left > 60) { const n = Math.floor((v.total - v.left) / 240), b = Math.floor((v.total - (was?.left ?? v.left)) / 240); if (n > b && !moved && Math.abs(v.left - v.total / 2) > 45) this.say('steady', { move: m }, { ttl: 20, scope }); }

    if (v.left <= COUNT + 0.6 && v.left > 0.05) this.plan(v.id, v.left, v.last ? (soft ? 'settle' : 'finish') : v.next?.kind === 'cool' || (soft && v.next) ? 'low' : v.next?.kind === 'rest' ? 'rest' : 'bell', soft);
    this.line.pump();
  }

  arrive(v, was, scope, moved) {
    const m = v.move, data = { move: m, next: v.next, round: v.round, rounds: v.rounds }, o = { scope }; let first = false;
    this.pending = null;
    if (v.kind === 'prep') { if (this.say('countIn', { move: v.next?.move || m }, o)) this.pending = scope; return; }
    if (v.kind === 'rest') return void this.say(m && /^(row|bike|sprint|run|walkup|walk|rope)$/.test(this.book.key(m) || '') ? 'restEasy' : 'rest', data, o);
    if (v.kind === 'cool' && this.coolSaid !== this.book.used) { this.coolSaid = this.book.used; first = this.say('coolDown', {}, o); }
    if (v.rounds > 1 && v.round > 1 && v.round !== this.round && v.kind === 'work') first = this.say(v.round === v.rounds ? 'lastRound' : 'newRound', data, o);
    this.round = v.round;
    if (!m) return;
    /* "same as before" is only true if the reps and the weight are the same, and if he heard them */
    const k = this.book.key(m) || m.name || m.id, now = JSON.stringify([m.amount ?? m.reps ?? m.metres ?? m.hold ?? m.seconds, m.kg, m.kgB, m.lb, m.pair]), again = this.met.get(k) === now;
    const opts = { scope, must: again || v.kind !== 'work' ? undefined : ['amount', 'kg'], said: () => this.met.set(k, now) };
    if (first) opts.ttl = 14;                                                                             /* it has to wait its turn */
    if (this.say(this.introFor(v, m, again), data, opts)) this.pending = scope;
    if (v.left > (v.kind === 'cool' ? 14 : 20)) this.say('cue', data, { scope, rank: 1, delay: v.kind === 'cool' ? 5.5 : 7, breath: 2.5, ttl: 14 });
  }

  /* Against last week. diff > 0 always means better. unit: 'round' | 'rep' | 'second' | 'kilo' | 'metre' */
  compare(diff, unit) {
    const n = Math.abs(Math.round(diff));
    return this.say(n === 0 ? 'level' : diff > 0 ? 'ahead' : 'behind', unit && n ? { by: unit === 'second' ? spokenTime(n) : many(n, unit) } : {});
  }
  /* He has gone lighter, slower or shorter. Always treated as good sense. */
  ease(data = {}) { return this.say('ease', data); }
  easyWeek() { return this.say('easyWeek'); }

  finish(data = {}) {
    if (this.over) return;
    const landed = this.landed(1.5); if (!landed) this.unplan(); this.planned = null; this.dropHold(); this.over = true;
    this.line.clear(undefined, 'finished'); this.line.hush('finished'); this.line.holds.clear();
    const soft = this.v?.kind === 'cool'; if (!landed) this.play(soft ? 'settle' : 'finish');
    this.line.hold('bell', this.now(), this.now() + (soft ? 1.2 : 1.6));
    this.say('finish', data, { ttl: 12 }); this.save();
  }
  /* Finished by mistake. Carries on where it was and still remembers every line he has heard, which begin() would forget. */
  undoFinish() {
    if (!this.over) return false;
    this.over = false; this.line.clear(undefined, 'not finished'); this.line.hush('not finished'); this.line.holds.clear(); this.sounds.stop?.();
    if (this.v) this.v.running = false;
    return true;
  }
}

export async function createCoach(options = {}) {
  let lines = options.lines;
  if (!lines) {
    try { const r = await fetch(new URL('./voice-lines.json', import.meta.url)); if (!r.ok) throw new Error(r.status); lines = await r.json(); }
    catch (e) { console.warn('Coach lines did not load, so sounds only for now.', e); }
  }
  const coach = new Coach({ ...options, lines });
  coach.speaker.wait?.();
  return coach;
}
