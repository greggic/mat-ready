/* What he thinks of the app, in his own words. It is kept on the phone with his record, and leaves only when he sends it himself.
   There is no server: the phone's own Share list opens with the words in it, and he picks who gets them. */
const dateText = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

export const kept = store => { const l = store.get('notes'); return Array.isArray(l) ? l.filter(n => n && typeof n.words === 'string' && typeof n.at === 'number') : []; };
export function keep(store, note) { const l = [...kept(store), note].slice(-40); store.set('notes', l); return l; }
export function drop(store, at) { store.set('notes', kept(store).filter(n => n.at !== at)); }
const sent = (store, ats) => store.set('notes', kept(store).map(n => ats.includes(n.at) ? { ...n, sent: true } : n));

/** Everything that goes, exactly as it is shown to him first */
export const asText = (notes, version) => [`Mat ready feedback${version ? `, version ${version}` : ''}`, ...notes.map(n => `${[dateText(n.day), n.after].filter(Boolean).join(', ')}\n${n.words.trim()}`)].join('\n\n');

/** 'shared', 'copied', 'stopped' if he changed his mind, or 'failed' */
export async function send(store, notes, version, nav = navigator) {
  const text = asText(notes, version), done = how => { sent(store, notes.map(n => n.at)); return how; };
  if (nav.share) { try { await nav.share({ text }); return done('shared'); } catch (e) { if (e?.name === 'AbortError') return 'stopped'; } }
  try { await nav.clipboard.writeText(text); return done('copied'); } catch { return 'failed'; }
}
