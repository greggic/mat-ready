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

  vega: { name: 'Vega', about: 'Champion lifter. Never misses a rep.', fine: true, fat: [-.7, -.95, -.4], box: { back: -21 },
    shape(x, y, z, d) {
      if (y > 117) { d = smin(d, ell(x, y, z, -1.8, 131.7, 0, 8.3, 8.1, 7.1), 1); d = smin(d, rod(x, y, z, -8.2, 136.4, 0, -13.2, 135.2, 0, 1.9, 2.5), 1); d = smin(d, rod(x, y, z, -13.2, 135.2, 0, -17, 123.5, 0, 2.9, .8), 1.4); }
      return her(x, y, z, d);
    },
    rigid: (x, y) => x < -9 && y > 118,
    colours: c => ({ skin: '#8a5233', hair: c.dark ? '#5a3a2c' : '#241611', shirt: c.pale ? '#0f6b70' : '#f3e6cf', shorts: c.dark ? '#6f7fb0' : '#27224d', tights: c.dark ? '#6f7fb0' : '#27224d', shoes: '#f4efe6', trim: c.pale ? '#241611' : '#17a398', dark: '#1a1210', lip: '#8e2f45' }),
    part: `if(arm&&a>41.&&a<45.5)return 7;if(a>11.&&n>-6.5&&y>58.)return 0;if(shoe)return b>65.2?4:2;if(y<76.)return b>25.5&&b<35.?7:6;if(y>78.5&&y<84.&&!arm)return 7;
if(y>119.5){${HERS}if(x<-8.&&y>134.4&&x>-11.)return 7;if(length(vec2(x+.4,y-124.2))<.95&&z>5.)return 7;float h=130.9+(x<3.5?(x-3.5)*1.1:(x-3.5)*.3);return y>max(h,121.)||x<-6.5?3:0;}
return y+min(0.,x)*.45<111.5||(y<116.&&length(vec2(x+.5,z))>8.4)?5:0;` },

  roxy: { name: 'Roxy Riot', about: 'Kickboxer. Loud music, louder kicks.', fine: true, fat: [-.7, -.9, -.35], bare: true, box: { back: -19, top: 146 },
    shape(x, y, z, d) {
      /* long on top and swept back, short at the sides */
      if (y > 112) { d = smin(d, ell(x, y, z, -1.6, 131.4, 0, 8.2, 8, 6.8), .8); d = smin(d, rod(x, y, z, 5.4, 137.2, 0, -5, 141, 0, 1.9, 3.1), 1.4); d = smin(d, rod(x, y, z, -5, 141, 0, -13, 134, 0, 3.1, 3), 1.4); d = smin(d, rod(x, y, z, -13, 134, 0, -14.6, 121, 0, 3, 1), 1.2); }
      return her(x, y, z, d);
    },
    rigid: (x, y) => y > 121 || (x < -8.5 && y > 116),
    colours: c => ({ skin: '#e2ab88', hair: '#2fb4e8', shirt: c.dark ? '#6d7690' : '#1c1d2b', shorts: '#2fb4e8', tights: c.dark ? '#6d7690' : '#1c1d2b', shoes: c.dark ? '#8b93ab' : '#101119', sole: '#e9f4f6', trim: '#eef3f7', dark: '#17121c', hand: '#eef3f7', lip: '#b0366f' }),
    part: `if(arm&&a>33.)return 7;if(a>2.5&&n>-6.5&&y>58.&&z>13.)return 0;if(y<78.&&b>44.)return b>65.2?4:(b<46.||abs(fract(b*.42)-.5)<.12&&x>1.5)?7:2;if(y<77.)return b<13.5?(z>9.&&abs(x+.4)<1.3?7:1):6;if(y<79.6)return 7;
if(y>119.5){${HERS}float h=131.+(x<3.5?(x-3.5)*1.15:(x-3.5)*.3);if(y>max(h,120.5)||x<-6.5)return z>4.4&&y<134.2+x*.12&&x<6.?9:3;return 0;}
if(x<-8.6&&y>113.)return 3;if(x>5.&&z<4.2&&abs(y-98.-z*1.1)<1.1)return 1;return y+min(0.,x)*.3<112.8&&z<(y>105.?11.5:14.)?5:0;` },

  thunder: { name: 'Lady Thunder', about: 'Undefeated. You will hear her coming.', fine: true, fat: [-.75, -.95, -.4], bare: true, box: { back: -20, top: 145 },
    shape(x, y, z, d) {
      /* a topknot, a fringe at the sides of her face, and a long plait down her back */
      if (y > 88 && x < 8) { if (y > 117) { d = smin(d, ell(x, y, z, -1.7, 131.6, 0, 8.4, 8.2, 7.2), 1); d = smin(d, ell(x, y, z, -5.4, 140, 0, 3.4, 3.1, 3.4), .8); d = smin(d, rod(x, y, z, 3.4, 133, 6.3, 3.6, 121.6, 6.1, 1.1, .5), .7); }
        const w = .55 * Math.sin(y * 1.25); d = smin(d, rod(x, y, z, -8.4, 128, 0, -13.4, 118, 0, 2.3, 2.3) + w * .6, 1); d = smin(d, rod(x, y, z, -13.4, 118, 0, -14, 97, 0, 2.3, 1.3) + w * .6, .8); }
      return her(x, y, z, d);
    },
    colours: c => ({ skin: '#c98f68', hair: c.dark ? '#4a4d5e' : '#16141c', shirt: c.dark ? '#23a877' : '#0d7f58', shorts: c.dark ? '#23a877' : '#0d7f58', tights: c.dark ? '#5f6a80' : '#20242f', shoes: c.dark ? '#23a877' : '#0d7f58', sole: '#eef3f7', trim: '#eef3f7', dark: '#17121c', lip: '#94304a' }),
    part: `if(arm&&a>29.&&a<44.5)return a<30.6||a>43.||abs(fract((a+n)*.22)-.5)<.1?7:5;if(a>5.5&&n>-6.5&&y>58.&&z>13.)return 0;if(y<78.&&b>41.)return b>65.2?4:(b<42.8||abs(fract((b+x)*.2)-.5)<.1)?7:2;if(y<76.)return b<11.+4.*step(z,9.)?1:6;if(y<81.5&&!arm)return x<-11.?3:7;
if(y>119.5){${HERS}if(y>132.2&&y<134.6&&x>-7.8&&x<9.)return 7;float h=131.2+(x<3.5?(x-3.5)*1.05:(x-3.5)*.3);return y>max(h,121.)||x<-6.5||(z>4.9&&x>1.6&&x<5.2&&y>120.5)?3:0;}
if(x<-9.4)return y<99.?7:3;if(x>1.&&abs((y-111.)+(z*.9))<1.&&y>97.)return 7;return y+z*.9>111.&&x>1.&&z<8.?0:y+min(0.,x)*.45<113.?5:0;` },

  martillo: { name: 'El Martillo', about: 'Masked wrestler. Every set is a title fight.', fat: [.35, .55, .3], bare: true,
    shape(x, y, z, d) { if (y > 117) { d = smin(d, ell(x, y, z, -.3, 129.6, 0, 9, 9.4, 7.4), 1.5); d = smin(d, rod(x, y, z, 5.5, 136.6, 0, -8.2, 134.5, 0, 1.6, 2), 1); } return d; },
    colours: c => ({ skin: '#a9693f', shorts: c.dark ? '#7f6bd6' : '#4a2c9c', tights: '#a9693f', shoes: c.dark ? '#7f6bd6' : '#4a2c9c', sole: '#f4efe6', shirt: '#a9693f', hair: c.dark ? '#7f6bd6' : '#4a2c9c', trim: '#8fe3dc', face: '#f5eee2', dark: '#140d0c' }),
    part: `if(y>116.8){if(x>2.&&length(vec2((y-127.6)*1.15,(z-3.)*.8+(y-127.6)*.35))<1.05)return 9;if(x>1.&&length(vec2((y-127.8)*.95,(z-3.1)*.62+(y-127.8)*.3))<2.05)return 8;if(x>4.&&length(vec2((y-121.6)*1.2,z*.75))<2.1)return length(vec2((y-121.6)*2.4,z*1.1))<1.6?0:8;return z<1.7&&(y>132.5||x<-4.)?7:3;}
if(arm)return a>39.&&a<45.5?7:0;if(y<78.&&b>43.)return b>65.2?4:(b<45.||(z>8.&&abs(x)<.9))?7:2;if(y<76.5&&b>26.&&b<34.5)return 1;if(y<76.&&b<9.5)return y>72.5?7:1;return 0;` },

  kev: { name: 'Big Kev', about: 'Gorilla. Works hard, says nothing.', fat: [1.5, 1.7, .9], bare: true, box: { top: 146 },
    shape(x, y, z, d) {
      if (y > 114) { d = smin(d, ell(x, y, z, -2.6, 134, 0, 8.6, 9.4, 6.4), 2.5); d = smin(d, ell(x, y, z, 6.8, 122.8, 0, 4.4, 4.2, 5), 2); d = smin(d, rod(x, y, z, 6.4, 129.8, 0, 5.4, 129.6, 4.6, 1.8, 1.5), 1.2); }
      if (y > 98 && y < 126) d = smin(d, rod(x, y, z, -3.4, 121, 0, -3, 111.5, 13, 6.4, 4.4), 4);
      if (y > 62 && y < 106) d = smin(d, ell(x, y, z, 2.2, 82, 0, 9.2, 13, 11.4), 4);
      return d;
    },
    colours: c => ({ skin: c.dark ? '#6b6f7a' : '#2c2a30', hair: c.dark ? '#6b6f7a' : '#2c2a30', shirt: c.dark ? '#a5abb8' : '#8d929c', tights: c.dark ? '#6b6f7a' : '#2c2a30', shoes: c.dark ? '#4d515c' : '#19181c', sole: '#5b5350', shorts: '#2a86a8', trim: '#e9f4f6', face: c.dark ? '#a59a96' : '#7a6e6c', dark: '#0d0b0c', hand: c.dark ? '#4d515c' : '#19181c' }),
    part: `if(y>116.){if(y>130.6&&y<134.6&&length(vec2(x+2.,z))>2.)return 7;${EYES(127.2, 2.7, .95)}if(x>8.&&length(vec2((y-124.7)*1.1,z-1.5))<.75)return 9;if(x>5.&&z<4.4&&abs(y-120.9-z*z*.06)<.38)return 9;return x>3.2&&y<130.8&&z<5.6?8:3;}
if(arm)return 0;if(shoe)return b>65.2?4:2;if(y<77.5)return y>74.5?7:b<16.?1:6;if(x<-2.4&&y<106.)return 5;return x>3.&&y>94.&&y<109.&&z<11.5?8:0;` },

  nan: { name: 'Iron Nan', about: 'Eighty one. Did this before breakfast.', fat: [.1, -.35, -.2], loose: true, box: { top: 147 },
    shape(x, y, z, d) {
      if (y > 118) { const curl = .45 * Math.sin(x * 1.5 + 1) * Math.sin(y * 1.4) * Math.sin(z * 1.5 + .8); d = smin(d, ell(x, y, z, -2.4, 131.6, 0, 9, 8.6, 8.4) + curl, .8); d = smin(d, ell(x, y, z, -4.6, 141, 0, 4.4, 4, 4.4) + curl, .8); }
      if (y > 64 && y < 100) d = smin(d, ell(x, y, z, 1.8, 80, 0, 8.4, 11, 11.2), 3);
      return d;
    },
    rigid: (x, y) => y > 122,
    colours: c => ({ skin: '#dba888', hair: c.pale ? '#8f95a3' : '#eceef2', shirt: c.pale ? '#7a2f86' : '#c9a4e6', shorts: c.pale ? '#7a2f86' : '#c9a4e6', tights: c.pale ? '#7a2f86' : '#c9a4e6', shoes: '#ff8fae', sole: '#f5eee2', trim: '#fffaf0', face: '#f7fbff', dark: '#2a1a24' }),
    part: `if(shoe)return b>65.2?4:2;if(arm&&a>1.)return a>43.5?0:(a>41.5||abs(x)<.7)?7:5;if(y<76.5)return abs(x)<.8&&z>8.?7:6;
if(y>119.){float r=length(vec2(y-127.2,z-2.9));if(x>3.5&&r<.8)return 9;if(x>2.5&&r<2.1)return 8;if(x>1.5&&r<2.75)return 9;if(x>-1.&&z>5.&&abs(y-127.6)<.45)return 9;if(x>6.&&z<1.7&&abs(y-121.9-z*z*.25)<.4)return 9;float h=131.+(x<3.5?(x-3.5)*1.2:(x-3.5)*.25);return y>max(h,122.)||x<-4.5?3:0;}
if(y>112.4&&y<114.6&&x>-4.)return 7;return y+min(0.,x)*.45<112.5||(y<118.2&&length(vec2(x+.5,z))>7.4)?(x>0.&&z<.55?7:5):0;` },

  burpee: { name: 'Captain Burpee', about: 'Astronaut. Finds gravity a bit much.', fat: [1.1, 1, 1.1], bare: true, box: { top: 145, front: 18.4 },
    shape(x, y, z, d) { if (y > 108) { d = Math.min(d, Math.hypot(x - .6, y - 129, z) - 12.2); d = smin(d, rod(x, y, z, -.4, 117.2, 0, -.4, 117.8, 0, 8.6, 8.6), 1); } if (y > 86 && y < 112) d = smin(d, ell(x, y, z, 8.4, 97.5, 0, 3, 4.4, 5.6), .8); return d; },
    rigid: (x, y, z) => y > 119.5 || (y > 116 && Math.hypot(x, z) > 7),
    colours: c => ({ skin: c.pale ? '#3f78b5' : '#eef1f4', hair: c.pale ? '#f3f4f6' : '#e4e8ee', shirt: c.pale ? '#3f78b5' : '#eef1f4', shorts: c.pale ? '#3f78b5' : '#eef1f4', tights: c.pale ? '#3f78b5' : '#eef1f4', shoes: '#7f8896', sole: '#3a3f49', trim: c.pale ? '#f3f4f6' : '#2468a8', face: '#8fd0e8', dark: '#29303c', hand: '#7f8896' }), shiny: 1,
    part: `if(y>115.6){float w=length(vec2((y-129.2)/7.4,z/8.8));return x>2.&&w<1.?8:x>1.&&w<1.13?9:y<119.?7:3;}if(arm)return (a>13.&&a<16.)||a>43.?7:0;if(shoe||(y<78.&&b>50.))return b>65.2?4:2;if(y<76.5&&b>19.&&b<22.)return 7;
if(x>7.6&&abs(y-97.5)<4.&&z<5.)return y>98.&&y<100.&&z>1.&&z<3.?7:y<96.5&&y>95.&&z<3.4?8:9;if(y>74.&&y<76.8)return 9;return 5;` },
};
export const partOf = id => `int part(){${START}${PEOPLE[id].part}}`;

/** The little picture of someone, made by portraits.html */
export const picture = id => new URL(`./people/${id}.webp`, import.meta.url).href;

/** Who fits the day, if he has not chosen: someone gentle on an easy day, someone loud on a hard one, and a different one each time. */
export function whoFor({ effort = 5, version = 'full', type = '', turn = 0 } = {}) {
  const from = version !== 'full' || effort <= 4 ? ['nan', 'burpee'] : type === 'hard' || effort >= 8 ? ['kev', 'roxy', 'martillo', 'thunder'] : ['vega', 'martillo', 'roxy', 'mack', 'thunder', 'kev', 'burpee', 'nan'];
  return from[((turn % from.length) + from.length) % from.length];
}
