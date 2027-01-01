/* His heart rate, as the iPhone app hears it from his Fitbit. The web page cannot hear one, so there it is never made and nothing about it shows.

   const pulse = createPulse({ now, tell });       // tell(what, more): passes a wish to the iPhone app
   pulse.hear({ state, name, found, wanted });     // the iPhone app says how the Fitbit is
   pulse.add([[ms, bpm], ...]);                    // and hands over readings, old ones again after the phone was locked
   pulse.latest();                                 // the number to show, or null if there is none to trust
   pulse.between(from, to);                        // what goes in a session's record
   pulse.need(true);                               // a screen that shows it is up

   In the record: heart: { every: 5, bpm: [92, 95, null, ...], average, highest }. Each number is the average of five seconds, the first being
   the five after Start, so it sits beside `times` and `pauses`, which count the same way. null: nothing was heard. */
export const EVERY = 5;
const FRESH = 12000, KEEP = 14 * 3600e3, LONGEST = 5 * 3600, TRUE = b => typeof b === 'number' && b >= 25 && b <= 250;

export function createPulse({ now = () => Date.now(), tell = () => {} } = {}) {
  let list = [], needed = null; const heard = new Set(), is = { state: 'off', name: '', found: [], wanted: false };
  const say = () => { for (const f of [...heard]) f(); };
  return {
    get state() { return is.state; }, get name() { return is.name; }, get found() { return is.found; }, get wanted() { return is.wanted; },
    on(f) { heard.add(f); return () => heard.delete(f); },
    hear(x) { for (const k in is) if (x?.[k] !== undefined) is[k] = x[k]; say(); },
    add(more) {
      const good = (Array.isArray(more) ? more : []).filter(r => Array.isArray(r) && Number.isFinite(r[0]) && TRUE(r[1])); if (!good.length) return;
      const late = list.length && good[0][0] <= list[list.length - 1][0]; list.push(...good);
      if (late) { const by = new Map(list); list = [...by].sort((a, b) => a[0] - b[0]); }
      const old = now() - KEEP; if (list[0][0] < old) list = list.filter(r => r[0] >= old); say();
    },
    latest() { const r = list[list.length - 1]; return is.wanted && r && Math.abs(now() - r[0]) < FRESH ? r[1] : null; },
    between(from, to) {
      const mine = list.filter(r => r[0] >= from && r[0] <= to && r[0] < from + LONGEST * 1000); if (!mine.length) return undefined;
      const sums = []; for (const [t, b] of mine) { const i = Math.floor((t - from) / 1000 / EVERY); (sums[i] ||= [0, 0])[0] += b; sums[i][1]++; }
      const bpm = Array.from(sums, s => s ? Math.round(s[0] / s[1]) : null), real = bpm.filter(x => x != null);
      return { every: EVERY, bpm, average: Math.round(real.reduce((a, x) => a + x, 0) / real.length), highest: Math.max(...mine.map(r => r[1])) };
    },
    need(on) { if (on === needed) return; needed = on; tell('heart', { need: on }); },
    turnOn() { tell('heart', { wanted: true }); }, turnOff() { tell('heart', { wanted: false }); }, use(id) { tell('heart', { use: id }); },
  };
}
/** The fuller of two records of the same session, so a reload never leaves it with less */
export const fuller = (a, b) => { const n = x => x?.bpm?.filter(y => y != null).length || 0; return n(b) > n(a) ? b : a ?? undefined; };
/** 'Average 128, highest 167', or '' */
export const inWords = heart => heart?.average ? `Average ${heart.average}, highest ${heart.highest}` : '';
