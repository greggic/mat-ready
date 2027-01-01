/* A workout in plain words, to paste into a chat: what was asked for, what he did, what he changed and how it felt. Pure: nothing saved, nothing sent. */
import { loadWords, kgOf } from '../core/app-bare/join.js';
import { inWords as felt } from './felt.js';
import { inWords as heart } from './pulse.js';
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`, some = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const date = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const unit = { reps: 'reps', hold: 'seconds', rounds: 'rounds' };

/** One workout. checkin: how he was that morning. said: his own notes from that day */
export function inChat(e, { name, checkin = null, said = [], tests = [] }) {
  const sets = (e.sets || []).reduce((a, x) => { const k = `${name(x.move)}${kgOf(x.load) ? ' ' + loadWords(x.load) : ''}${x.light ? ', light' : ''}`, g = a.find(y => y.k === k); g ? g.l.push(x) : a.push({ k, l: [x] }); return a; }, []);
  return [`${date(e.day)}: ${e.name || 'Session'}${e.key ? ` (${e.key})` : ''}${e.version && e.version !== 'full' ? `, ${e.version} version` : ''}${e.early ? ', finished early' : ''}`,
    `${clock(e.seconds || 0)} of training${e.effort ? `, effort ${e.effort} of 10` : ''}${e.planned ? `. The plan: ${e.planned.minutes} minutes, effort ${e.planned.effort}` : ''}`,
    checkin && ['sleep', 'soreness', 'energy'].some(k => checkin[k]) && `That day, out of 3: sleep ${checkin.sleep || '?'}, body ${checkin.soreness || '?'}, energy ${checkin.energy || '?'}${checkin.flag && checkin.flag !== 'none' ? `, ${checkin.flag}` : ''}`,
    heart(e.heart) && `Heart rate: ${heart(e.heart)}`,
    ...sets.map(({ k, l }) => `- ${k}: ${l.map(x => x.did).join(', ')} ${l[0].unit}${l[0].each ? ' each side' : ''}${l.some(x => x.did !== x.target) ? ` (asked for ${l[0].target})` : ''}`),
    ...(e.circuits || []).map(c => `- ${c.block}: ${c.time != null ? clock(c.time) : `${some(c.rounds || 0, 'round')}${c.items ? ` and ${some(c.items, 'move')}` : ''}`}`),
    ...tests.map(t => `- Test, ${t.name}: ${t.value}`),
    e.mine?.length && `Changed from the plan: ${e.mine.map(m => `${m.move ? name(m.move) : m.block} ${m.plan} to ${m.now} ${unit[m.kind]}`).join(', ')}`,
    e.felt && Object.keys(e.felt).length && `How it felt: ${felt(e.felt, name).join('; ')}`, said.length && `Notes: ${said.join(' / ')}`].filter(Boolean).join('\n');
}
