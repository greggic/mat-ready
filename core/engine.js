/*
  Session engine and saved data. No libraries, no look, no page needed except for attach() and shareExport().

  THE ENGINE
    const engine = createEngine();            // createEngine({now}) takes your own clock, in milliseconds
    engine.load(session, {key: 'w1d1'});      // {segments:[...]} or the original app's array; throws SessionError if unusable
    engine.on('*', e => ...);                 // or one type: engine.on('segment', ...). Returns a function that stops it
    engine.start(); engine.pause(); engine.resume();   // a double tap counts once. When the page itself pauses, use pause({auto: true})
    engine.next();      // the big button. Circuit: this move is done. Anything else: on to the next segment
    engine.skip();      // leave the whole segment, circuits included
    engine.back();      // circuit: undo the last move. Otherwise restart this segment, or go to the one before in its first 3 s
    engine.askEnd();    // two taps to end: 'armed' first, 'ended' if tapped again within 4 s (a bounce stays 'armed'). engine.end() ends at once
    engine.undoEnd();   // ended by mistake: back to where it was, paused, or finished and still to log. After a reload use session.undoEnd()
    engine.finish();    // stop here and count it as done. Returns the result
    engine.rewind();    // after a phone lock: return, paused, to where the phone went away
    engine.correct(index, {rounds, items});   // put right a circuit score after missed taps
    engine.state();     // everything a screen needs, worked out for this instant; changes nothing
    engine.result();    // what to log. engine.unload() when logged
    engine.snapshot() / engine.restore(snap, {go: false})   // restore() never throws: {ok, reason}

  EVENTS (each has type, index, segment, late: how many ms ago it really happened)
    segment (a new one is showing), rest (as well as segment, when it is a rest), segmentEnd {why}, ten (10 seconds left),
    count {n: 3|2|1}, halfway, cue {at, scope} (a beep part way through, such as a 20 second hang), item (circuit move on),
    round {rounds}, catchup {away, passed, again: true if he only glanced in between}, start, pause, resume, back, rewind, correct, finish {result}, end {result},
    load, restore, unload, blocked {reason: double-tap, just-changed, time-up or first}, and change (once after anything a screen should redraw for).
    Beeps missed while the phone was locked are dropped, never played late in a burst.
    Play the segment sound only if e.late < 1500.

  BEEPS PART WAY THROUGH
    Say so outright where it matters: cues: [20] on a segment or a circuit move, or seconds: 30, sides: 2 on a circuit move.
    Without that they are read from the words, and only when a move is plainly a hold: '30 sec each side', 'Hang for 20 seconds'.
    Reps and tempo ('8 reps, 3 sec down') never beep. A timed segment beeps only if its words say 'beep'.

  SAVED DATA
    const store = createStore();              // {storage, now, key} can be given
    const session = attach(engine, store);    // ticks, keeps the session in progress safe, catches up on return
    session.undoEnd();                        // brings back the last session ended by mistake, even after a reload
    session.log({effort: 7});                 // save the result; {saved: false} means it is in memory only, so say so
    store.sessions(), store.addSession(result), store.setWeight('goblet', 16), store.weight('goblet', 16),
    store.addTest('pullups', 4), store.best('pullups'), store.set('sound', false), store.get('sound', true),
    store.remove(id), store.exportText(), store.importText(text), store.status()
    Text that came from an imported file is only data: put it on the page with textContent, never innerHTML.
*/

export const VERSION = 1;
const copy = x => JSON.parse(JSON.stringify(x));
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const num = x => (typeof x === 'number' || (typeof x === 'string' && x.trim() !== '')) && Number.isFinite(Number(x)) ? Number(x) : null;
const text = x => x == null ? '' : String(x);

/* ---------- reading a session ---------- */

export class SessionError extends Error {
  constructor(problems) { super('This session cannot be used: ' + problems.join(' ')); this.name = 'SessionError'; this.problems = problems; }
}

const TIME = /(\d+(?:\.\d+)?)[\s-]*(?:minutes?|mins?)\b(?:\s*(?:and\s*)?(\d+)[\s-]*(?:seconds?|secs?|s)\b)?|(\d+(?:\.\d+)?)[\s-]*(?:seconds?|secs?|s)\b/i;
const SIDES = /^\s*(?:an?|on)\s+(?:side|arm|leg|hand|foot)\b|\b(?:each|per|every)[\s-]+(?:side|arm|leg|hand|foot)\b|\b(?:a side|both sides)\b|\/\s*(?:side|arm|leg)\b/i;
const TEMPO = /^\s*(?:slow\s+|controlled\s+)?(?:down|up|lower\w*|descent|negatives?|eccentric|pauses?|stops?|(?:each|per|every|a)\s+(?:way|rep|stage)|(?:on|at) the)\b/i;
const REPS = /\breps?\b|\btimes\b|\d+\s*(?:x|each|per|a side)\b|\bx\s*\d/i;
function cuesFor(raw, seconds, isItem) {
  const ok = list => [...new Set(list.map(num).filter(n => n > 0 && (seconds == null || n < seconds)))].sort((a, b) => a - b);
  if (Array.isArray(raw.cues)) return ok(raw.cues);
  const words = text(raw.text), given = isItem ? num(raw.seconds) : null;
  if (given > 0) return ok(raw.sides === 2 || SIDES.test(words) ? [given, given * 2] : [given]);
  const m = words.match(TIME);
  if (!m) return [];
  const n = m[1] ? m[1] * 60 + Number(m[2] || 0) : Number(m[3]), before = words.slice(0, m.index), after = words.slice(m.index + m[0].length);
  if (!isItem) return /beep/i.test(words) ? ok([n]) : [];
  // Anything counted first, and any time that is about how a rep is done, cannot say when to beep. Silence beats a false beep.
  if (n < 5 || /\d|\b(?:then|after|reps?|lower|pause|down)\b/i.test(before) || TEMPO.test(after) || REPS.test(after)) return [];
  return ok(raw.sides === 2 || SIDES.test(after) ? [n, n * 2] : [n]);
}

/** Reads either format. Returns {segments, seconds, open, problems}; never throws. */
export function readSession(input) {
  const problems = [], segments = [], ids = new Set();
  const list = Array.isArray(input) ? input : isObj(input) && Array.isArray(input.segments) ? input.segments : null;
  if (!list) return { segments, seconds: 0, open: false, problems: ['It has no list of segments.'] };
  if (!list.length) problems.push('It has no segments.');
  list.forEach((given, i) => {
    const at = `Segment ${i + 1}`;
    if (!isObj(given)) { problems.push(`${at} is not a segment.`); return; }
    let raw; try { raw = copy(given); } catch { problems.push(`${at} cannot be read.`); return; }
    const old = !('seconds' in raw) && ('t' in raw || 'c' in raw);
    if (old) {
      const { m, t, d, k, b, c, max, ...rest } = raw;
      raw = { ...rest, move: m, seconds: t, text: d, kind: k, block: b };
      if (c) { raw.items = c; raw.rounds = max ?? null; }
    }
    const circuit = raw.kind === 'circuit' || raw.items != null;
    const seconds = raw.seconds == null ? null : num(raw.seconds);
    if (raw.seconds != null && !(seconds > 0 && seconds <= 86400)) { problems.push(`${at} has a length of ${JSON.stringify(raw.seconds)}.`); return; }
    let id = text(raw.id) || `s${i + 1}`; while (ids.has(id)) id += '+'; ids.add(id);
    const s = { ...raw, id, block: text(raw.block), kind: circuit ? 'circuit' : text(raw.kind) || 'work', type: circuit ? 'circuit' : 'timed', seconds, move: raw.move ?? null, text: text(raw.text) };
    if (circuit) {
      if (!Array.isArray(raw.items) || !raw.items.length) { problems.push(`${at} is a circuit with no moves.`); return; }
      s.items = raw.items.map(x => Array.isArray(x) ? { move: x[0] ?? null, text: text(x[1]) } : isObj(x) ? { ...x, move: x.move ?? null, text: text(x.text) } : null);
      if (s.items.some(x => !x || (x.move == null && !x.text))) { problems.push(`${at} has a move that cannot be read.`); return; }
      s.items.forEach(x => { x.cues = cuesFor(x, null, true); });
      s.rounds = raw.rounds == null ? null : num(raw.rounds);
      if (raw.rounds != null && !(Number.isInteger(s.rounds) && s.rounds > 0 && s.rounds < 1000)) { problems.push(`${at} asks for ${JSON.stringify(raw.rounds)} rounds.`); return; }
      s.cues = Array.isArray(raw.cues) ? cuesFor(raw, seconds, false) : [];
    } else s.cues = cuesFor(raw, seconds, false);
    segments.push(s);
  });
  return { segments, seconds: segments.reduce((a, s) => a + (s.seconds || 0), 0), open: segments.some(s => s.seconds == null), problems };
}

/* ---------- the engine ---------- */

const STATUSES = ['running', 'paused', 'finished'];
const SKEW = 5000;          // a gap between ticks longer than this counts as the phone having been away
const GLANCE = 20000;       // back for less than this before the next gap is only a glance: rewind still goes to the first one

export function createEngine({ now = () => Date.now(), random = Math.random, guardMs = 300, graceMs = 500, lateMs = 1200, onError = e => console.error(e) } = {}) {
  const listeners = new Set(), queue = [];
  let flushing = false, segs = [], run = null, status = 'idle', meta = {}, before = null, lastTap = {}, lastAuto = -Infinity, armed = -Infinity, ended = null;
  // run = {id, i, at, startedAt, endedAt, active, pausedMs, pausedAt, pauses: [[from, to]], away, early, rec: [{el, why, from, to, rounds, item, itemAt}]}
  // from and to are the clock times a segment really began and ended, pauses and all. A session begun before they were kept has none.
  // el is time spent in a segment while running. at is the clock time up to which el is counted.

  const seg = () => segs[run?.i], rec = () => run.rec[run.i];
  const lenOf = s => s.seconds == null ? Infinity : s.seconds * 1000;
  // Offered for two minutes after a return, and gone once he has tapped on, so it can never throw away newer work.
  const canRewind = () => !!before && clock() - before.t < 120000;
  const live = () => status === 'running' || status === 'paused';
  const push = (type, more = {}) => { const index = more.index ?? run?.i ?? null; queue.push({ late: 0, ...more, type, index, segment: index == null ? null : segs[index] ?? null }); };
  const CUE = new Set(['ten', 'count', 'halfway', 'cue']);
  // Events go out only once the engine has settled, so a listener may safely call next(), pause() and so on.
  function flush() {
    if (flushing) return;
    flushing = true;
    try {
      while (queue.length) {
        const batch = queue.splice(0);
        if (batch.some(e => !CUE.has(e.type))) batch.push({ type: 'change', late: 0, index: run?.i ?? null, segment: seg() ?? null });
        for (const e of batch) for (const l of [...listeners]) if (l.type === '*' || l.type === e.type) { try { l.fn(e); } catch (err) { try { onError(err); } catch { /* the timer goes on */ } } }
      }
    } finally { flushing = false; }
  }
  const act = fn => { const r = fn(clock()); flush(); return r; };
  const clock = () => { const t = Number(now()); return Number.isFinite(t) ? t : run?.at ?? 0; };

  const fresh = s => s.type === 'circuit' ? { el: 0, why: null, rounds: 0, item: 0, itemAt: 0 } : { el: 0, why: null };
  function enter(i, record, t, quiet = false) {
    run.i = i; const r = run.rec[i] = record || { ...fresh(segs[i]), from: t }; r.why = null; delete r.to; run.rec.length = i + 1;
    if (!quiet) announce(0);
  }
  function announce(late) { push('segment', { late }); if (seg().kind === 'rest') push('rest', { late }); }
  function leave(why, t, late = 0) { rec().why = why; rec().to = t; push('segmentEnd', { why, late, rounds: rec().rounds }); }
  function unpause(t) { const from = run.pausedAt ?? t; if (t > from) { run.pausedMs += t - from; (run.pauses ||= []).push([from, t]); } run.pausedAt = null; }
  function complete(t, early = false) {
    if (status === 'paused') unpause(t);
    status = 'finished'; run.endedAt = t; run.early = early; run.at = clock();
    push('finish', { late: Math.max(0, clock() - t), result: result() });
  }

  /* Fires what fell between two moments of a segment. nowEl is where the clock really is, so older cues can be told apart. */
  function cues(s, r, from, to, nowEl) {
    const out = [], hit = (type, at, more) => { if (at > from && at <= to && nowEl - at <= lateMs) out.push({ type, at, ...more }); };
    const len = lenOf(s);
    if (len < Infinity) {
      if (len >= 60000) hit('halfway', len / 2);
      if (len >= 20000) hit('ten', len - 10000);
      if (len >= 5000) for (const n of [3, 2, 1]) hit('count', len - n * 1000, { n });
    }
    for (const c of s.cues) hit('cue', c * 1000, { seconds: c, scope: 'segment' });
    if (s.type === 'circuit') for (const c of s.items[r.item].cues) hit('cue', r.itemAt + c * 1000, { seconds: c, scope: 'item' });
    const last = out.filter(x => x.type === 'count').pop();
    for (const { at, ...x } of out.sort((a, b) => a.at - b.at)) if (x.type !== 'count' || x.n === last.n) push(x.type, { ...x, late: nowEl - at });
  }

  /* Brings the session up to this moment. Everything that takes time goes through here. */
  function advance(t) {
    if (status !== 'running') return;
    let rest = t - run.at;
    if (rest <= 0) { if (rest < 0) run.at = t; return; }      // the clock was put back: carry on from here, lose nothing
    const gap = rest, from = run.i, away = gap > SKEW;
    const again = away && !!before && run.at - before.t < GLANCE;
    if (away) { before = { snap: again ? before.snap : snapshot(), t }; run.away += gap; }
    run.at = t;
    let crossed = false;
    for (;;) {
      const s = seg(), r = rec(), len = lenOf(s), step = Math.min(rest, len - r.el);
      cues(s, r, r.el, r.el + step, r.el + rest);
      r.el += step; run.active += step; rest -= step;
      if (r.el < len) break;
      leave(s.type === 'circuit' ? 'cap' : 'time', t - rest, rest);
      crossed = true; lastAuto = t;
      if (run.i + 1 >= segs.length) { complete(t - rest); break; }
      enter(run.i + 1, null, t - rest, true);
      if (rest < lenOf(seg())) announce(rest);
    }
    if (away) push('catchup', { away: gap, again, passed: Array.from({ length: run.i - from + (status === 'finished' ? 1 : 0) }, (_, k) => from + k) });
    return crossed;
  }

  function moveOn(why, t) {
    leave(why, t);
    if (run.i + 1 >= segs.length) complete(t); else enter(run.i + 1, null, t);
  }
  // A second tap within a blink is a wet finger. A tap just as the segment changed by itself was meant for the one before.
  const bounce = (name, t) => { const d = t - (lastTap[name] ?? -Infinity), yes = d >= 0 && d < guardMs; if (yes) push('blocked', { reason: 'double-tap' }); return yes; };
  function stray(name, t) {
    if (bounce(name, t)) return true;
    if (name !== 'back' && t - lastAuto >= 0 && t - lastAuto < graceMs) { push('blocked', { reason: 'just-changed' }); return true; }
    lastTap[name] = t; before = null;
    return false;
  }

  function result() {
    if (!run) return null;
    const secs = ms => Math.round(ms / 1000), end = run.endedAt ?? run.at, since = t => Number.isFinite(t) ? Math.max(0, secs(t - run.startedAt)) : null;      // seconds after Start
    const circuits = run.rec.map((r, index) => ({ r, s: segs[index], index })).filter(x => x.s.type === 'circuit').map(({ r, s, index }) => {
      const hit = r.why === 'rounds' && s.rounds != null && r.rounds >= s.rounds;
      return { index, id: s.id, block: s.block, rounds: r.rounds, items: r.item, target: s.rounds, seconds: secs(r.el), time: hit ? secs(r.el) : null, capped: r.why === 'cap' };
    });
    const real = segs.filter(s => !s.change).length, full = run.rec.filter((r, i) => !segs[i].change && ['time', 'cap', 'rounds', 'tap'].includes(r.why)).length, one = circuits.length === 1 ? circuits[0] : null;
    return {
      ...meta, runId: run.id, done: status === 'finished', early: !!run.early, startedAt: run.startedAt, endedAt: end,
      seconds: secs(run.active), pausedSeconds: secs(run.pausedMs), awaySeconds: secs(run.away), completed: real ? full / real : 0,
      rounds: one ? one.rounds : null, items: one ? one.items : null, time: one ? one.time : null, circuits,
      segments: run.rec.map((r, i) => ({ id: segs[i].id, move: segs[i].move, seconds: secs(r.el), why: r.why, from: since(r.from), to: since(r.to) })),
      pauses: (run.pauses || []).map(p => p.map(since)).filter(([a, b]) => b > a),
    };
  }

  function snapshot() {
    if (!run || !STATUSES.includes(status)) return null;
    return copy({ v: VERSION, savedAt: status === 'running' ? run.at : clock(), status, meta, run, segments: segs });
  }

  const api = {
    on(type, fn) { const l = { type, fn }; listeners.add(l); return () => listeners.delete(l); },
    load(session, about = {}) {
      const read = readSession(session);
      if (read.problems.length) throw new SessionError(read.problems);
      segs = read.segments; meta = copy(about); run = null; before = ended = null; status = 'ready'; queue.length = 0;
      push('load'); flush();
      return { count: segs.length, seconds: read.seconds, open: read.open };
    },
    start: () => act(t => {
      if (status !== 'ready') return false;
      run = { id: `s-${Math.round(t).toString(36)}-${Math.floor(random() * 1e9).toString(36)}`, i: 0, at: t, startedAt: t, endedAt: null, active: 0, pausedMs: 0, pausedAt: null, pauses: [], away: 0, early: false, rec: [] };
      status = 'running'; lastTap = { next: t, toggle: t }; lastAuto = armed = -Infinity;   // the same button may now say Next or Pause
      push('start'); enter(0, null, t);
      return true;
    }),
    tick: () => act(t => { advance(t); return status; }),
    pause: ({ auto = false } = {}) => act(t => {
      advance(t);
      if (status !== 'running' || (auto !== true && bounce('toggle', t))) return false;
      if (auto !== true) lastTap.toggle = t;
      status = 'paused'; run.pausedAt = t; push('pause');
      return true;
    }),
    resume: () => act(t => {
      if (status !== 'paused' || bounce('toggle', t)) return false;
      lastTap.toggle = lastTap.next = t;
      unpause(t); run.at = t; status = 'running'; before = null; push('resume');
      return true;
    }),
    next: () => act(t => {
      advance(t);
      if (!live() || stray('next', t)) return false;
      const s = seg(), r = rec();
      if (s.type !== 'circuit') { moveOn(s.seconds == null ? 'tap' : 'skip', t); return true; }
      r.item++; r.itemAt = r.el;
      if (r.item >= s.items.length) { r.item = 0; r.rounds++; push('round', { rounds: r.rounds, target: s.rounds }); }
      if (s.rounds != null && r.rounds >= s.rounds) moveOn('rounds', t); else push('item', { item: r.item });
      return true;
    }),
    skip: () => act(t => {
      advance(t);
      if (!live() || stray('next', t)) return false;
      moveOn('skip', t);
      return true;
    }),
    back: () => act(t => {
      advance(t);
      const offer = before;
      if (!(live() || status === 'finished') || stray('back', t)) return false;
      const no = reason => { before = offer; push('blocked', { reason }); return false; };      // nothing changed, so rewind is still on offer
      const undo = r => { if (r.item) r.item--; else { r.rounds--; r.item = segs[run.i].items.length - 1; } r.itemAt = r.el; };
      const wasFinished = status === 'finished';
      const s = seg(), r = rec();
      if (!wasFinished && s.type === 'circuit' && (r.item || r.rounds)) { undo(r); push('back'); push('item', { item: r.item }); return true; }
      let to = wasFinished || (s.type !== 'circuit' && r.el > 3000 && !s.change) ? run.i : run.i - 1;
      if (!wasFinished) while (to > 0 && segs[to].change) to--;      // change: true is only time to get to the next step, so there is nothing in it to go back to
      if (to < 0) { if (s.type === 'circuit') return no('first'); to = 0; }      // its clock is running: never start that afresh
      const old = run.rec[to];
      let keep = wasFinished && old.why === 'finish' ? old : null;
      if (segs[to].type === 'circuit' && old && (to !== run.i || wasFinished)) {
        // A score that ran to its time limit stands. Going back must never wipe it.
        if (old.why === 'cap') return no('time-up');
        keep = old;
      }
      if (wasFinished) { status = 'paused'; run.pausedAt = run.endedAt; run.endedAt = null; run.early = false; }
      const finished = keep && keep.why === 'rounds';
      push('back'); enter(to, keep, t, true);
      if (finished) undo(rec());
      announce(0);
      return true;
    }),
    finish: () => act(t => {
      advance(t);
      if (live()) { before = null; leave('finish', t); complete(t, true); }
      return status === 'finished' ? result() : null;
    }),
    end: () => act(t => {
      advance(t);
      if (!run || status === 'ended') return null;
      ended = snapshot();
      if (live()) leave('end', t);
      status = 'ended'; run.endedAt ??= t; before = null;
      const r = result(); push('end', { result: r, snap: ended });
      return r;
    }),
    askEnd() {
      const t = clock();
      if (!run || status === 'ended') return null;
      const d = t - (lastTap.end ?? -Infinity), wet = d >= 0 && d < guardMs; lastTap.end = t;
      if (t >= armed && t - armed < 4000) { if (wet) return 'armed'; armed = -Infinity; api.end(); return 'ended'; }
      armed = t; return 'armed';
    },
    undoEnd: () => status === 'ended' && !!ended && api.restore(ended, { maxAge: Infinity }).ok,
    correct: (index, { rounds, items = 0 } = {}) => act(t => {
      advance(t);
      const s = segs[index], r = run?.rec[index];
      if (!r || s.type !== 'circuit' || !Number.isInteger(rounds) || rounds < 0 || rounds > 999 || !Number.isInteger(items) || items < 0 || items >= s.items.length) return false;
      if (s.rounds != null && (rounds > s.rounds || (rounds === s.rounds && (items || !r.why)))) return false;
      r.rounds = rounds; r.item = items; r.itemAt = r.el; before = null; push('correct', { index });
      return true;
    }),
    rewind: () => act(t => {
      advance(t);
      if (!canRewind()) return false;
      const { snap } = before; before = null;
      const id = run.id; run = snap.run; run.id = id; status = 'paused'; run.pausedAt = run.at; run.endedAt = null; lastAuto = -Infinity;
      push('rewind'); announce(0);
      return true;
    }),
    canRewind,
    /** He has seen that the clock ran on and is happy with where it is: stop offering to go back. */
    stay() { before = null; },
    unload() { const had = status !== 'idle'; run = null; segs = []; meta = {}; status = 'idle'; before = ended = null; if (had) push('unload'); flush(); },
    result, snapshot: () => { const t = clock(); advance(t); const s = snapshot(); flush(); return s; },
    /** go: true carries on as if the page had never closed, catching up. Otherwise it waits, paused, where it was saved. */
    restore(snap, { go = false, maxAge = 6 * 3600e3 } = {}) {
      const bad = reason => ({ ok: false, reason });
      let next;
      try {
        if (!isObj(snap)) return bad('none');
        if (snap.v > VERSION) return bad('newer');
        next = copy(snap);
        const r = next.run, list = readSession({ segments: next.segments }), fin = n => typeof n === 'number' && Number.isFinite(n);
        if (next.v !== VERSION || list.problems.length || !isObj(r) || !STATUSES.includes(next.status) || !fin(next.savedAt)) return bad('corrupt');
        if (typeof r.id !== 'string' || !Number.isInteger(r.i) || !list.segments[r.i] || !Array.isArray(r.rec) || r.rec.length !== r.i + 1) return bad('corrupt');
        if (![r.at, r.startedAt, r.active, r.pausedMs, r.away].every(fin) || (r.pausedAt != null && !fin(r.pausedAt)) || (r.pauses != null && !(Array.isArray(r.pauses) && r.pauses.every(p => Array.isArray(p) && p.length === 2 && p.every(fin)))) || (next.status === 'finished') !== fin(r.endedAt)) return bad('corrupt');
        for (let i = 0; i < r.rec.length; i++) {
          const x = r.rec[i], s = list.segments[i];
          if (!isObj(x) || !fin(x.el) || x.el < 0 || x.el > lenOf(s)) return bad('corrupt');
          if (s.type === 'circuit' && !(Number.isInteger(x.rounds) && x.rounds >= 0 && Number.isInteger(x.item) && s.items[x.item] && fin(x.itemAt))) return bad('corrupt');
        }
        if (next.status !== 'finished' && clock() - next.savedAt > maxAge) return bad('expired');   // done but not logged yet never expires
        segs = list.segments;
      } catch { return bad('corrupt'); }
      run = next.run; meta = isObj(next.meta) ? next.meta : {}; status = next.status; before = ended = null; lastTap = {}; lastAuto = armed = -Infinity; queue.length = 0;
      if (status === 'running' && !go) { status = 'paused'; run.pausedAt = run.at; }
      push('restore');
      if (status !== 'finished') announce(0);
      act(t => advance(t));
      return { ok: true, status };
    },
    state() {
      const total = segs.reduce((a, s) => a + (s.seconds || 0), 0);
      const base = { status, meta, count: segs.length, total, segments: segs, canRewind: canRewind() };
      if (!run) return { ...base, index: 0, segment: segs[0] ?? null, next: segs[1] ?? null, elapsed: 0, left: segs[0]?.seconds ?? null, leftMs: segs[0]?.seconds != null ? segs[0].seconds * 1000 : null, sessionLeft: total, progress: 0, circuit: null, move: segs[0]?.items?.[0].move ?? segs[0]?.move ?? null, text: segs[0]?.items?.[0].text ?? segs[0]?.text ?? '' };
      const s = seg(), r = rec(), len = lenOf(s), over = status === 'finished' || status === 'ended';
      const el = Math.min(len, r.el + (status === 'running' ? Math.max(0, clock() - run.at) : 0)), leftMs = len === Infinity ? null : len - el;
      const after = segs.slice(run.i + 1).reduce((a, x) => a + (x.seconds || 0), 0), item = s.type === 'circuit' ? s.items[r.item] : s;
      const past = segs.slice(0, run.i).reduce((a, x) => a + (x.seconds || 0), 0);
      return {
        ...base, index: run.i, segment: s, next: segs[run.i + 1] ?? null, move: item.move, text: item.text,
        elapsed: Math.floor(el / 1000), left: leftMs == null ? null : Math.ceil(leftMs / 1000), leftMs,
        sessionLeft: over ? 0 : Math.ceil((leftMs || 0) / 1000) + after,
        progress: status === 'finished' ? 1 : total ? Math.min(1, (past + (len === Infinity ? 0 : el / 1000)) / total) : run.i / segs.length,
        circuit: s.type === 'circuit' ? { items: s.items, item: r.item, nextItem: s.items[(r.item + 1) % s.items.length], rounds: r.rounds, target: s.rounds, itemElapsed: Math.max(0, Math.floor((el - r.itemAt) / 1000)) } : null,
      };
    },
  };
  return api;
}

/* ---------- days, in the phone's own time ---------- */

const two = n => String(n).padStart(2, '0');
const DAY = /^(\d{4})-(\d\d)-(\d\d)$/;
/** The local calendar day, '2026-12-29'. */
export const dayKey = (at = Date.now()) => { const d = new Date(at); return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const dayUTC = key => { const m = DAY.exec(key); if (!m) return null; const t = Date.UTC(+m[1], m[2] - 1, +m[3]); return new Date(t).toISOString().slice(0, 10) === key ? t : null; };
export const isDay = key => typeof key === 'string' && dayUTC(key) != null;
/** Whole days from a to b. Counted on the calendar, so 23 and 25 hour days still count as one. */
export const daysBetween = (a, b) => isDay(a) && isDay(b) ? Math.round((dayUTC(b) - dayUTC(a)) / 864e5) : null;
export const addDays = (key, n) => isDay(key) ? new Date(dayUTC(key) + n * 864e5).toISOString().slice(0, 10) : null;
/** Where a day falls in a plan. week and day count from 0 and stay inside the plan; before and after say when they had to. */
export function planDay(startDay, today = dayKey(), weeks = 4) {
  const n = daysBetween(startDay, today);
  if (n == null) return null;
  const i = Math.min(weeks * 7 - 1, Math.max(0, n));
  return { week: Math.floor(i / 7), day: i % 7, index: n, before: n < 0, after: n >= weeks * 7 };
}
/** Milliseconds until the local date changes, so a page left open can turn over by itself. */
export const untilTomorrow = (at = Date.now()) => { const d = new Date(at); return Math.max(1, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - at); };

/* ---------- saved data ---------- */

const TYPES = ['session', 'weight', 'test', 'setting'], LATEST = 4102444800000;   // 1 January 2100
const AHEAD = 366 * 864e5, BRINK = LATEST - 1e11;                                   // see tame()
const stamp = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x < LATEST;

/** One saved thing, checked. Returns a clean copy, or null if it cannot be trusted. */
function cleanEntry(raw) {
  try {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 200 || !TYPES.includes(raw.type) || !stamp(raw.updated)) return null;
    if (raw.id.startsWith('setting:') !== (raw.type === 'setting')) return null;
    if (raw.gone === true) return { id: raw.id, type: raw.type, gone: true, updated: raw.updated };
    const e = copy(raw), name = x => typeof x === 'string' && x.length > 0 && x.length <= 200;
    if (e.type === 'setting') return name(e.name) && e.id === 'setting:' + e.name && 'value' in e ? e : null;
    if (!stamp(e.at) || !isDay(e.day)) return null;
    const count = x => x == null || (typeof x === 'number' && Number.isFinite(x) && x >= 0);
    if (e.type === 'session') return typeof e.done === 'boolean' && (e.key == null || name(e.key)) && ['rounds', 'items', 'time', 'seconds'].every(k => count(e[k])) && (e.circuits == null || Array.isArray(e.circuits)) ? e : null;
    if (e.type === 'weight') return name(e.move) && typeof e.kg === 'number' && e.kg >= 0 && e.kg <= 1000 ? e : null;
    return name(e.name) && typeof e.value === 'number' && Number.isFinite(e.value) ? e : null;
  } catch { return null; }
}
const beats = (a, b) => !b || a.updated > b.updated || (a.updated === b.updated && JSON.stringify(a) > JSON.stringify(b));

/** The original app's saved data on this device. It keeps a synced copy in matready1 and changes still to sync in matready1p. Away from
    there nothing ever syncs, so everything is in the second. Give the result to store.importText(JSON.stringify(...)). null if there is none. */
export function readOriginal(storage = globalThis.localStorage) {
  const part = k => { try { const o = JSON.parse(storage.getItem(k)); return isObj(o) ? o : {}; } catch { return {}; } };
  const synced = part('matready1'), waiting = part('matready1p'), all = { ...synced };
  for (const [k, v] of Object.entries(waiting)) all[k] = isObj(v) ? { ...(isObj(synced[k]) ? synced[k] : {}), ...v } : v;
  return Object.keys(all).length ? all : null;
}
/** The original app's data (see readOriginal), turned into entries. The same data always gives the same entries. */
export function fromOriginal(old, startDay = '2026-12-28') {
  const out = [], noon = key => { const m = DAY.exec(key); return new Date(+m[1], m[2] - 1, +m[3], 12).getTime(); };
  if (!isObj(old)) return out;
  for (const [k, v] of Object.entries(old)) {
    const m = /^w([1-4])d([1-7])$/.exec(k);
    if (m && isObj(v) && v.done === true) {
      const planned = noon(addDays(startDay, (m[1] - 1) * 7 + (m[2] - 1))), said = typeof v.at === 'string' ? Date.parse(v.at) : NaN, at = stamp(said) ? said : planned;
      const n = x => num(x) >= 0 ? num(x) : null;
      out.push({ id: 'orig-' + k, type: 'session', key: k, day: dayKey(at), at, done: true, rounds: n(v.rounds), time: n(v.time) || null, updated: at });
    }
  }
  const start = noon(startDay);
  if (isObj(old.kg)) for (const [move, kg] of Object.entries(old.kg)) out.push({ id: 'orig-kg-' + move, type: 'weight', move, kg: num(kg), at: start, day: startDay, updated: start });
  if (isObj(old.pull)) for (const [w, v] of Object.entries(old.pull)) if (/^w[1-4]$/.test(w)) { const day = addDays(startDay, (w[1] - 1) * 7), at = noon(day); out.push({ id: 'orig-pull-' + w, type: 'test', name: 'pullups', value: num(v), at, day, updated: at }); }
  return out.map(cleanEntry).filter(Boolean);
}

export function createStore({ storage, now = () => Date.now(), random = Math.random, key = 'matready2' } = {}) {
  let box = storage;
  if (box === undefined) { try { box = globalThis.localStorage; } catch { box = null; } }
  const PREV = key + '.prev', BAD = key + '.bad', RUN = key + '.run', ENDED = key + '.ended';
  const read = k => { try { return box ? box.getItem(k) : null; } catch { return null; } };
  const write = (k, v) => { try { box.setItem(k, v); return box.getItem(k) === v; } catch { return false; } };
  const drop = k => { try { box?.removeItem(k); } catch { /* nothing to do */ } };
  let all = new Map(), lastRaw = null, dirty = false, readOnly = false, problem = null, runLost = false;
  const listeners = new Set();
  const tell = () => { for (const f of [...listeners]) { try { f(api.status()); } catch (e) { console.error(e); } } };

  /* {entries, bad, newer} from saved text, or null when it is not ours or is damaged. */
  function parse(raw) {
    let o; try { o = JSON.parse(raw); } catch { return null; }
    if (!isObj(o) || !Array.isArray(o.entries) || typeof o.v !== 'number') return null;
    if (o.v > VERSION) return { newer: true, entries: [], bad: 0 };
    const entries = o.entries.map(cleanEntry);
    return { entries: entries.filter(Boolean), bad: entries.filter(e => !e).length };
  }
  function merge(entries, into = all) {
    const n = { added: 0, updated: 0, same: 0 };
    for (const e of entries) { const old = into.get(e.id); if (old && old.type !== e.type) n.same++; else if (beats(e, old)) { into.set(e.id, e); n[old ? 'updated' : 'added']++; } else n.same++; }
    return n;
  }
  /* Every save is stamped later than everything before it, so one stamp at the end of time would leave no room for another.
     Stamps past the limit are brought back to now, in their own order. Says how many. */
  function tame(entries, limit) {
    const far = entries.filter(e => e.updated > limit).sort((a, b) => a.updated - b.updated);
    let t = Math.max(now(), ...[...all.values(), ...entries].filter(e => e.updated <= limit).map(e => e.updated + 1));
    for (const e of far) e.updated = t++;
    return far;
  }
  function pull() {
    const raw = read(key);
    if (raw === lastRaw) return;
    if (raw == null) { lastRaw = null; if (all.size) dirty = true; return; }
    const got = parse(raw);
    if (got?.newer) { readOnly = true; problem = 'newer'; return; }
    readOnly = false; if (problem === 'newer') problem = null;
    if (!got || got.bad) { if (read(BAD) !== raw) write(BAD, raw); problem = got ? 'damaged' : 'corrupt'; }
    if (got) { if (tame(got.entries, Math.max(BRINK, now() + AHEAD)).length) dirty = true; merge(got.entries); }
    lastRaw = raw;
  }
  function load() {
    pull();
    if (problem === 'corrupt' || problem === 'damaged' || (lastRaw == null && !readOnly)) {
      const prev = read(PREV), got = prev && parse(prev);
      if (got && !got.newer && got.entries.length) {
        tame(got.entries, Math.max(BRINK, now() + AHEAD)); merge(got.entries);
        problem = problem === 'damaged' ? 'damaged' : 'recovered'; dirty = true;
      }
    }
  }
  /* Writes everything. The last good copy is kept beside it. If the phone is full the data stays in memory and is tried again. */
  function save() {
    dirty = true;
    if (!box) { tell(); return false; }
    pull();                                    // another tab may have saved since
    if (readOnly) { tell(); return false; }
    const raw = JSON.stringify({ v: VERSION, entries: [...all.values()] }), old = read(key);
    if (old === raw) { dirty = false; tell(); return true; }
    if (old && parse(old)) write(PREV, old);
    let ok = write(key, raw);
    for (const spare of [ENDED, BAD, PREV]) if (!ok && read(spare) != null) { drop(spare); ok = write(key, raw); }
    if (ok) { lastRaw = raw; dirty = false; if (problem === 'full') problem = null; } else problem = 'full';
    tell();
    return ok;
  }
  const next = () => { let top = 0; for (const e of all.values()) top = Math.max(top, e.updated); return Math.max(now(), top + 1); };
  function put(e) {
    const clean = cleanEntry({ ...e, updated: next() });
    if (!clean) throw new TypeError('That cannot be saved: ' + JSON.stringify(e).slice(0, 200));
    all.set(clean.id, clean); save();
    return copy(clean);
  }
  const list = (type, test = () => true) => [...all.values()].filter(e => e.type === type && !e.gone && test(e)).sort((a, b) => a.at - b.at || a.updated - b.updated).map(copy);
  const newId = p => { let id; do id = `${p}-${Math.round(now()).toString(36)}-${Math.floor(random() * 1e9).toString(36)}`; while (all.has(id)); return id; };
  const newest = items => items.reduce((a, b) => !a || b.updated > a.updated ? b : a, null);

  const api = {
    /** Logging the same run twice replaces it, so a double tap or a reload cannot count it twice. */
    addSession(result, extra = {}) {
      if (!isObj(result)) throw new TypeError('There is no session to save.');
      const { segments, runId, startedAt, ...keep } = result, at = startedAt ?? now();
      const k = extra.key ?? keep.key;
      return put({ done: true, ...keep, ...extra, key: k == null ? null : String(k), id: runId || newId('s'), type: 'session', at, day: dayKey(at) });
    },
    sessions: ({ key: k, done } = {}) => list('session', e => (k == null || e.key === k) && (done == null || e.done === done)),
    session: k => list('session', e => e.key === k && e.done).pop() ?? null,
    setWeight(move, kg, extra = {}) { const at = now(); return put({ ...extra, id: newId('w'), type: 'weight', move, kg: Number(kg), at, day: dayKey(at) }); },
    /** The weight he last chose. Use a separate name where one move has two weights, such as goblet and gobletSat. */
    weight: (move, otherwise = null) => newest([...all.values()].filter(e => e.type === 'weight' && !e.gone && e.move === move))?.kg ?? otherwise,
    weights: move => list('weight', e => move == null || e.move === move),
    addTest(name, value, extra = {}) { const at = extra.at ?? now(); return put({ ...extra, id: newId('t'), type: 'test', name, value: Number(value), at, day: dayKey(at) }); },
    tests: name => list('test', e => name == null || e.name === name),
    best: (name, { lower = false } = {}) => list('test', e => e.name === name).reduce((a, b) => !a || (lower ? b.value < a.value : b.value > a.value) ? b : a, null),
    set: (name, value) => put({ id: 'setting:' + name, type: 'setting', name, value }).value,
    get(name, otherwise = null) { const e = all.get('setting:' + name); return e && !e.gone && e.type === 'setting' ? copy(e.value) : otherwise; },
    remove(id) { const e = all.get(id); if (!e || e.gone) return false; all.set(id, { id, type: e.type, gone: true, updated: next() }); save(); return true; },
    find(id) { const e = all.get(id); return e && !e.gone ? copy(e) : null; },
    entries: () => [...all.values()].map(copy),

    exportText: () => JSON.stringify({ app: 'mat-ready', v: VERSION, exportedAt: new Date(now()).toISOString(), entries: [...all.values()] }, null, 1),
    exportName: () => `mat-ready-${dayKey(now())}.json`,
    /** Adds what is in the file, leaving out entries it cannot read (bad says how many). replace: true makes the log match the file
        instead, so it changes nothing at all unless every entry can be read. */
    importText(raw, { replace = false } = {}) {
      const no = reason => ({ ok: false, reason, added: 0, updated: 0, same: 0, bad: 0 });
      if (typeof raw !== 'string' || !raw.trim()) return no('empty');
      if (raw.length > 5e6) return no('too-big');
      let o; try { o = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { return no('not-readable'); }
      let got;
      if (isObj(o) && Array.isArray(o.entries)) got = parse(JSON.stringify(o));
      else if (isObj(o)) { const entries = fromOriginal(o); got = entries.length ? { entries, bad: 0 } : null; }
      if (!got) return no('not-ours');
      if (got.newer) return no('newer');
      if (got.bad && !got.entries.length) return no('damaged');
      if (replace && !got.entries.length) return no('empty');
      pull();
      if (readOnly) return no('newer-on-phone');
      if (replace && got.bad) return { ...no('damaged'), bad: got.bad };
      // A stamp over a year ahead is a wrong clock or a damaged file. Such an entry is taken in, but never over one already here.
      const far = tame(got.entries, now() + AHEAD), known = replace ? [] : far.filter(e => all.has(e.id));
      if (known.length) got.entries = got.entries.filter(e => !known.includes(e));
      if (replace) {
        const keep = new Map(); merge(got.entries, keep);
        // What the file lacks is marked as removed, so another open tab does not bring it back.
        let t = next(); for (const e of got.entries) t = Math.max(t, e.updated + 1);
        const goal = new Map();
        for (const [id, e] of all) if (!keep.has(id)) goal.set(id, { id, type: e.type, gone: true, updated: t });
        for (const [id, e] of keep) goal.set(id, all.has(id) && !beats(e, all.get(id)) && JSON.stringify(e) !== JSON.stringify(all.get(id)) ? { ...e, updated: t } : e);
        all = goal;
        return { ok: true, saved: save(), added: keep.size, updated: 0, same: 0, bad: got.bad };
      }
      const n = merge(got.entries); n.same += known.length;
      return { ok: true, saved: save(), ...n, bad: got.bad };
    },

    /** The session in progress is kept apart from the log. If it will not fit, status() says so. */
    saveRun(snap) {
      const raw = JSON.stringify(snap), was = runLost;
      let ok = !!box && !readOnly && write(RUN, raw);
      if (box && !readOnly) for (const spare of [ENDED, PREV, BAD]) if (!ok && read(spare) != null) { drop(spare); ok = write(RUN, raw); }
      runLost = !ok; if (runLost !== was) tell();
      return ok;
    },
    loadRun: () => { try { return JSON.parse(read(RUN)); } catch { return null; } },
    clearRun() { drop(RUN); if (runLost) { runLost = false; tell(); } },
    /** The last session he ended without logging, in case it was a mistake. null forgets it. */
    keepEnded: snap => { if (!snap) drop(ENDED); else if (box && !readOnly) write(ENDED, JSON.stringify(snap)); },
    loadEnded: () => { try { return JSON.parse(read(ENDED)); } catch { return null; } },

    /** saved: everything is on the phone, the session in progress included. problem: null, full, corrupt, damaged, recovered, newer or no-storage. */
    status: () => ({ saved: !dirty && !runLost, problem: box ? problem ?? (runLost ? 'full' : null) : 'no-storage', readOnly, count: [...all.values()].filter(e => !e.gone).length }),
    /** The untouched text of a damaged log, if there is one, so it can be offered as a file. */
    damagedCopy: () => read(BAD),
    /** Tries again to save the log. true if the log is on the phone. */
    retry: () => dirty ? save() : true,
    /** Call when another tab has saved. */
    refresh() { pull(); tell(); },
    onStatus(f) { listeners.add(f); return () => listeners.delete(f); },
    key,
  };
  load();
  if (dirty) save();
  return api;
}

/* ---------- joining them to a page ---------- */

/** Runs the clock, saves the session in progress every few seconds and whenever the page is hidden, and logs the result. */
export function attach(engine, store, { every = 200, saveEvery = 3000, win = globalThis.window } = {}) {
  const doc = win.document;
  let lastSave = 0, lastRetry = 0, tried = null;
  const keep = () => { const s = engine.snapshot(); if (s) { store.saveRun(s); lastSave = Date.now(); } };
  const beat = () => {
    const s = engine.tick(), t = Date.now();
    if (s === 'running' && Math.abs(t - lastSave) >= saveEvery) keep();
    if (Math.abs(t - lastRetry) >= 15000) { lastRetry = t; if (!store.status().saved) store.retry(); }
  };
  const seen = () => { engine.tick(); if (doc.visibilityState === 'hidden') keep(); };
  const other = e => { if (e.key === store.key) store.refresh(); };
  const off = engine.on('*', e => { if (e.type === 'start') store.keepEnded(null); if (e.type === 'end') store.keepEnded(e.snap); if (e.type === 'end' || e.type === 'unload') store.clearRun(); else if (e.type === 'change') keep(); });
  const timer = win.setInterval(beat, every);
  doc.addEventListener('visibilitychange', seen); win.addEventListener('pagehide', keep); win.addEventListener('pageshow', beat); win.addEventListener('storage', other);
  return {
    /** Picks up a session that was interrupted. Call it every time the page opens. After 6 hours it says 'expired' and leaves the
        saved copy alone: offer it with resumeSaved({maxAge: Infinity}), or call store.clearRun(). 'logged' means it is already in the log. */
    resumeSaved: options => { const snap = store.loadRun(); if (!snap) return { ok: false, reason: 'none' }; if (store.find(snap.run?.id)) { store.clearRun(); return { ok: false, reason: 'logged' }; } const r = engine.restore(snap, options); if (r.reason === 'corrupt') store.clearRun(); return r; },
    /** Brings back the last session ended by mistake: paused, or finished and waiting to be logged. False if there is none. */
    undoEnd() {
      let ok = engine.undoEnd();
      if (!ok && ['idle', 'ready'].includes(engine.state().status)) { const snap = store.loadEnded(); ok = !!snap && !store.find(snap.run?.id) && engine.restore(snap).ok; }
      if (ok) store.keepEnded(null);
      return ok;
    },
    /** Saves the finished session. If the phone would not take it, the session stays loaded so nothing is lost.
        If another tab has already logged this session, and got at least as far, that entry is kept and returned with already: true. */
    log(extra = {}) {
      const r = engine.result();
      if (!r || engine.state().status !== 'finished') return { saved: false, entry: null };
      store.refresh();
      const other = tried === r.runId ? null : store.find(r.runId);
      if (other && (other.seconds ?? 0) >= r.seconds) { engine.unload(); return { saved: store.retry(), entry: other, already: true }; }
      tried = r.runId;
      const entry = store.addSession(r, extra), saved = store.retry();      // the log itself, whatever became of the copy in progress
      if (saved) engine.unload();
      return { saved, entry };
    },
    detach() { off(); win.clearInterval(timer); doc.removeEventListener('visibilitychange', seen); win.removeEventListener('pagehide', keep); win.removeEventListener('pageshow', beat); win.removeEventListener('storage', other); },
  };
}

/** Hands the log over as a file: the phone's share sheet where there is one, otherwise a download. Call it from a tap. */
export async function shareExport(store) {
  const file = new File([store.exportText()], store.exportName(), { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
/** Reads a chosen file into the log. */
export async function importFile(store, file, options) {
  if (!file || file.size > 5e7) return { ok: false, reason: file ? 'too-big' : 'empty', added: 0, updated: 0, same: 0, bad: 0 };
  let raw; try { raw = await file.text(); } catch { return { ok: false, reason: 'not-readable', added: 0, updated: 0, same: 0, bad: 0 }; }
  return store.importText(raw, options);
}
