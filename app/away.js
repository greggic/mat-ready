/* His record, kept in a private store of his own on GitHub, so it can be read and learned from without him sending anything. Off until he
   gives it a key in Settings. The key opens that one store and nothing else.

   The key is kept apart from his record, so it is never in a copy he saves or shares, and it goes to GitHub and nowhere else.
   One file, the whole record, written again after each workout. The store keeps every older one. */
const STORE = 'mat-ready-record', FILE = 'record.json', KEPT = 'matready-away';
const base64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
/** Whose store it is: the same account the app is served from. null where there is none, such as a copy on a computer */
export const ownerOf = host => /^([a-z\d-]+)\.github\.io$/i.exec(host || '')?.[1] || null;

export function createAway({ store, owner = ownerOf(location.hostname), storage, get = (...a) => fetch(...a), now = Date.now } = {}) {
  const disk = () => { try { return storage || localStorage; } catch { return null; } };
  const read = () => { try { const v = JSON.parse(disk()?.getItem(KEPT)); return v && typeof v.key === 'string' ? v : null; } catch { return null; } };
  const write = v => { try { if (v) disk().setItem(KEPT, JSON.stringify(v)); else disk().removeItem(KEPT); return true; } catch { return false; } };
  const newest = () => Math.max(0, ...store.entries().map(e => e.updated || 0)), home = `https://api.github.com/repos/${owner}/${STORE}`, heard = new Set();
  let busy = null, wrong = '';
  const ask = (path, key, more = {}) => get(home + path, { cache: 'no-store', ...more, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${key}`, ...(more.body ? { 'Content-Type': 'application/json' } : {}) } });
  const tell = () => { for (const f of heard) f(); };
  const words = s => s === 401 ? 'GitHub did not take the key. It may have run out, or been copied short. Make a new one.' : [403, 404].includes(s) ? 'That key does not open your store. Check it was made for it, with Contents set to Read and write.' : 'GitHub could not be reached. It will be tried again.';
  async function put(key) {
    for (let go = 0; go < 2; go++) {
      const had = await ask(`/contents/${FILE}`, key); if (!had.ok && had.status !== 404) return had.status; const sha = had.ok ? (await had.json()).sha : undefined;
      const r = await ask(`/contents/${FILE}`, key, { method: 'PUT', body: JSON.stringify({ message: 'Record', content: base64(store.exportText()), ...(sha ? { sha } : {}) }) }); if (r.ok) return 200; if (r.status !== 409 && r.status !== 422) return r.status;      // written from somewhere else at the same moment: look again, once
    }
    return 409;
  }
  /** Sends the record if anything in it is new. Never throws, and two at once are one */
  function soon() {
    const is = read(); if (!owner || !is || busy) return busy || Promise.resolve(false); const upTo = newest(); if (is.upTo >= upTo) return Promise.resolve(true);
    return busy = (async () => { let s = 0; try { s = await put(is.key); } catch { /* no signal */ } wrong = s === 200 ? '' : words(s); const still = read(); if (s === 200 && still?.key === is.key) write({ ...still, upTo, at: now() }); return s === 200; })().finally(() => { busy = null; tell(); });
  }
  return { can: !!owner, soon, on: f => { heard.add(f); return () => heard.delete(f); },
    get is() { const v = read(); return { on: !!v, at: v?.at || null, behind: !!v && !(v.upTo >= newest()), busy: !!busy, wrong }; },
    /** Takes the key, and keeps it only if the first copy goes through. '' when it did, or what went wrong */
    async start(key) { key = key.trim(); if (!key) return 'Paste the key first.'; const upTo = newest(); let s = 0; try { s = await put(key); } catch { /* no signal */ } if (s !== 200) return words(s); wrong = ''; return write({ key, upTo, at: now() }) ? '' : 'This phone would not keep the key.'; },
    stop() { write(null); wrong = ''; } };
}
