/* Before he starts: what today is for, and what to have out. Both are worked out from the steps he is about to be given, never from
   the plan's full day, so a ten minute version, an easier one or a weight he has changed is always told truly. */

const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
const stepsOf = segs => segs.flatMap(s => s.items || [s]);

/* What each piece is called on the screen, in the order he would fetch it. Weights come first and are done apart, as they need their numbers. */
const PIECE = [['bench', 'Bench'], ['pull-up bar', 'Pull-up bar'], ['punch bag', 'Punch bag'], ['gloves', 'Gloves'], ['skipping rope', 'Skipping rope'], ['ab roller', 'Ab roller'], ['water rower', 'Rower'], ['bike', 'Bike'], ['treadmill', 'Treadmill'],
  ['wobble board', 'Wobble board'], ['half ball', 'Half ball'], ['cork blocks', 'Cork blocks'], ['flat band', 'Light band'], ['mat', 'Mat']];

/** Everything today's steps use, as short words: ['Kettlebells 12, 16 and 24kg', 'Pull-up bar', 'Mat'] */
export function kitFor(segs, moves) {
  const bells = new Set(), pairs = new Set(), singles = new Set(), has = new Set();
  for (const x of stepsOf(segs)) {
    for (const k of moves[x.move]?.kit || []) if (k !== 'kettlebell' && k !== 'dumbbells') has.add(k);
    if (x.lb) (moves[x.move]?.pair ? pairs : singles).add(x.lb); else for (const kg of [x.kg, x.kgB]) if (kg) bells.add(kg);
    if (/cork block/i.test(x.text || '')) has.add('cork blocks');
    if (/gloves on/i.test(x.text || '') || x.move === 'bag') has.add('gloves');
  }
  const up = s => [...s].sort((a, b) => a - b), out = [];
  if (bells.size) out.push(`Kettlebell${bells.size > 1 ? 's' : ''} ${list(up(bells))}kg`);
  if (pairs.size) out.push(`Dumbbell pair${pairs.size > 1 ? 's' : ''} ${list(up(pairs))}lb`);
  if (singles.size) out.push(`One ${list(up(singles))}lb dumbbell`);
  const known = new Set(PIECE.map(([k]) => k));
  return [...out, ...PIECE.filter(([k]) => has.has(k)).map(([, name]) => name), ...[...has].filter(k => !known.has(k)).map(k => k[0].toUpperCase() + k.slice(1))];
}

/* What the day trains, and the one thing to hold on to. A Saturday's second line is the plan's own, as it changes week by week. */
const FOCUS = {
  'Squat and pull': ['Strong legs, strong pull', 'Sit deep in every squat. Lower slowly from every pull-up.'],
  'Easy engine': ['Your heart and lungs', 'Keep it easy. If you can’t say a full sentence, slow down.'],
  'Hinge and press': ['Strong hips and shoulders', 'Push your hips back, keep your back long, press straight up.'],
  'Reset': ['Loosen up', 'Go slowly and breathe. Nothing today should feel hard.'],
  'One side at a time': ['Even up left and right', 'Same depth, same speed, both sides. Don’t lean.'],
  'Five minute rounds': ['Lasting whole rounds on the mat', null],
  'Long intervals': ['A bigger engine', null],
  'The long haul': ['Strength that lasts', null],
};
/** {what, think}: today's focus in a few words, and the one thing to think about. */
export function focusFor(day) {
  const s = day.session, [what, think] = FOCUS[s.name] || ['Staying strong when you’re tired', null];
  if (day.segments[0].block === 'Ten gentle minutes') return { what: 'Loosen up', think: 'Go slowly and breathe. Nothing today should feel hard.' };
  if (think) return { what, think };
  if (day.version === 'min') return { what: 'Staying strong when you’re tired', think: 'Eight minutes against the clock. Start at a pace you can keep.' };
  return { what, think: day.version === 'full' || day.planEasy ? s.why : 'Less of it today. Hold one steady pace.' };
}
