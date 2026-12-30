/* Turning the figure by hand: drag sideways to spin, up and down to look from above, pinch to come closer.
   el fills with the figure. A tap that did not move is still a tap, so whatever el does when pressed still works. */
const SLOP = 8;
export function turnable(el, figure, { mirrored = () => false, onTurn = null } = {}) {
  const down = new Map(); let moved = false, was = null, speed = 0, last = 0, gap = 0;
  const perPixel = () => Math.PI * 1.5 / Math.max(260, Math.min(520, el.clientWidth || 375)), apart = () => { const [a, b] = [...down.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', e => { if (e.button) return; if (!down.size) { moved = false; was = { x: e.clientX, y: e.clientY }; speed = 0; } down.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (down.size === 2) { gap = apart(); moved = true; } try { el.setPointerCapture(e.pointerId); } catch { /* a made-up press, in the tests */ } });
  el.addEventListener('pointermove', e => {
    const p = down.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; if (!moved && Math.hypot(e.clientX - was.x, e.clientY - was.y) < SLOP) return;
    if (!moved) { moved = true; } p.x = e.clientX; p.y = e.clientY; const f = figure(); if (!f?.turn) return;
    if (down.size === 2) { const g = apart(); if (gap > 0) f.turn(0, 0, g / gap); gap = g; onTurn?.(); return; }
    const k = perPixel(), round = -dx * k * (mirrored() ? -1 : 1), t = e.timeStamp; if (f.turn(round, dy * k * .6)) onTurn?.(); speed = t > last ? speed * .5 + round / Math.max(8, t - last) * .5 : speed; last = t;
  });
  const up = e => { if (!down.delete(e.pointerId)) return; if (!down.size && moved && e.type === 'pointerup' && e.timeStamp - last < 60) figure()?.fling?.(speed); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('click', e => { if (moved && e.detail) { e.stopImmediatePropagation(); e.preventDefault(); } moved = false; }, true);
}
