/* Who shows him the moves. They all have the same bones, so every move fits every one of them. What differs is the shape, the clothes and the colours.

   shape(x, y, z, d, at)  changes the sculpture near a point. d is how far the point is from the plain body, z is always to the side and never minus
   fine     a finer face than the first man's
   fat      how much thicker the body, arms and legs are than the first man's
   box      how far the sculpture reaches, if it is bigger than him
   rigid    true for a point that must move with the head, such as a hat
   part     which colour a point is, in the graphics card's own language. The numbers are the places in `colours`
   glb      instead of all but name, about and colours: a 3D model file, such as './people/someone.glb'. glb-figure.js says what it needs.
            List the model, glb-figure.js and the three files in vendor/ in sw.js, or make-site.py stops
   Nobody wears red or amber, so no one is lost against the hot walls.
   colours  0 skin, 1 shorts, 2 shoes, 3 hair, 4 soles, 5 top, 6 legs, 7 trim, 8 face, 9 dark, 10 lips, 11 whites of the eyes. hand: his hands, if not skin */
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const ell = (x, y, z, cx, cy, cz, a, b, c) => { x -= cx; y -= cy; z -= cz; const k = Math.sqrt(x * x / (a * a) + y * y / (b * b) + z * z / (c * c)), g = Math.sqrt(x * x / (a * a * a * a) + y * y / (b * b * b * b) + z * z / (c * c * c * c)); return g < 1e-6 ? -Math.min(a, b, c) : k * (k - 1) / g; };
const rod = (x, y, z, ax, ay, az, bx, by, bz, r, R) => { const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az, h = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)); return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - r - (R - r) * h; };

/* The beginnings every part() shares: where a point is on the body, arm (a) and leg (b), and whether it is on an arm or a shoe */
const START = `float x=vO.x,y=vO.y,z=abs(vO.z),a=(109.-y)*.70711+(z-15.)*.70711,n=(y-109.)*.70711+(z-15.)*.70711,b=(67.-y)*.95106+(z-8.)*.30902;bool arm=n>-6.5&&y>58.&&z>11.,shoe=y<78.&&b>56.8;`;
/* Eyes, brows and a mouth for him, and a finer face for the women: eyes with whites and lashes, brows, lips */
const HIS = `if(x>3.2){float ey=y-127.3,ez=z-2.8;if(length(vec2(ey,ez))<.68)return 9;if(length(vec2(ey*1.9,ez))<1.35)return 11;if(z>1.&&z<4.7&&abs(y-129.5+(z-2.6)*(z-2.6)*.12)<.42)return 9;if(x>5.&&z<2.3&&abs(y-122.1-z*z*.09)<.3)return 10;}`;
const HERS = `if(x>3.2){float ey=y-127.1,ez=z-2.75,lid=ey+ez*ez*.22-ez*.12;if(abs(ez)<1.75&&lid>.45&&lid<.98)return 9;if(length(vec2(ey,ez-.05))<.72)return 9;if(length(vec2(ey*1.7,ez))<1.45&&lid<.6)return 11;if(z>1.2&&z<4.6&&abs(y-129.75-(z-1.2)*.28+(z-3.2)*(z-3.2)*.07)<.3)return 9;if(length(vec2((y-122.6)*1.25,z*.62))<1.15)return 10;}`;
/* An athlete's build, shared by the women: a little narrower at the waist */
const her = (x, y, z, d) => { if (y > 58 && y < 98 && z < 17) { const w = Math.max(0, 1 - ((y - 85) / 9.5) ** 2); d += .75 * w * w; } return d; };
const EYES = (y, z, r) => `if(x>3.&&length(vec2((y-${y.toFixed(1)}),(z-${z.toFixed(1)})*.8))<${r.toFixed(2)})return 9;`;

export const PEOPLE = {
  mack: { name: 'Mack', about: 'Your usual man. Steady.', fat: [0, 0, 0], loose: true, colours: () => ({ lip: '#6b3524' }),
    part: `if(a>13.&&n>-6.5&&y>58.)return 0;if(shoe)return b>65.2?4:2;if(y<76.5)return b<17.2?1:6;
if(y>119.5){${HIS}float h=131.8+(x<3.5?(x-3.5)*1.05:(x-3.5)*.25);return y>max(h,124.)&&!(z>6.&&length(vec2((x+.6)/2.5,(y-127.8)/3.4))<1.)?3:0;}
return y+min(0.,x)*.45<113.||(y<118.2&&length(vec2(x+.5,z))>7.4)?5:0;` },

  juri: { name: 'Juri', about: 'Quick feet, sharper elbows.', glb: './people/juri.glb', colours: () => ({}) },

  yennefer: { name: 'Yennefer', about: 'Calm, exact, and hard to knock off balance.', glb: './people/yennefer.glb', colours: () => ({}) },

  goggins: { name: 'Goggins', about: 'No shortcuts. Every rep counts.', glb: './people/goggins.glb', colours: () => ({}) },
};
export const partOf = id => `int part(){${START}${PEOPLE[id].part}}`;

/** The little picture of someone, made by portraits.html */
export const picture = id => new URL(`./people/${id}.webp`, import.meta.url).href;

/** Who fits the day, if he has not chosen: someone gentle on an easy day, someone loud on a hard one, and a different one each time. */
export function whoFor({ effort = 5, version = 'full', type = '', turn = 0 } = {}) {
  const from = version !== 'full' || effort <= 4 ? ['mack', 'yennefer'] : type === 'hard' || effort >= 8 ? ['goggins', 'juri'] : ['mack', 'juri', 'yennefer', 'goggins'];
  return from[((turn % from.length) + from.length) % from.length];
}
