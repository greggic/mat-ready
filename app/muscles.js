/* Which muscles a move works, in plain words. Every move in the two move files says which muscles do the work (primary) and which help
   (secondary), and the names are theirs. */
export const MUSCLES = {
  quads: 'Front of thighs',
  hamstrings: 'Back of thighs',
  glutes: 'Backside',
  'side-glutes': 'Sides of hips',
  adductors: 'Inner thighs',
  calves: 'Calves',
  shins: 'Shins',
  ankles: 'Ankles and feet',
  'hip-flexors': 'Front of hips',
  abs: 'Stomach',
  obliques: 'Waist',
  'lower-back': 'Lower back',
  'upper-back': 'Upper back',
  lats: 'Sides of back',
  'upper-traps': 'Tops of shoulders',
  chest: 'Chest',
  serratus: 'Side ribs',
  'front-shoulders': 'Front of shoulders',
  'side-shoulders': 'Side of shoulders',
  'rear-shoulders': 'Back of shoulders',
  biceps: 'Front of upper arms',
  triceps: 'Back of upper arms',
  forearms: 'Forearms and grip',
  breathing: 'Breathing muscles',
};
export const NAMES = Object.keys(MUSCLES);

/** { main: [names], help: [names] } for a move, each muscle once */
export function worked(move) {
  const known = l => (l || []).filter(n => MUSCLES[n]), main = known(move?.muscles?.primary);
  return { main, help: known(move?.muscles?.secondary).filter(n => !main.includes(n)) };
}
export const inWords = names => names.map(n => MUSCLES[n]);
