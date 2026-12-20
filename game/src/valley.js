// valley.js — the pine valley itself: terrain heights, river, lake, grass strip,
// village, fire sites and the three missions. Pure data + geometry, no drawing.
// World units are metres on the map (x east, y north); altitudes are feet.

export const WORLD = 8000;
export const WATER_ALT = 190;              // lake / river surface, feet
export const LAKE = { x: 3250, y: 1750, rx: 950, ry: 680 };
export const STRIP = { x: 4720, y: 2620, halfLen: 380, halfWid: 34, alt: 248 };
export const VILLAGE = { x: 5250, y: 5650 };
export const TOWER = { x: 5120, y: 5480 };

export const riverX = (y) => 4050 + 880 * Math.sin(y / 1450) + 380 * Math.sin(y / 540 + 1.3);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist2 = (x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1; return dx * dx + dy * dy; };

// Deterministic hash so trees / houses never jump between frames.
export function hash2(a, b) {
  let h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Terrain height in feet. A carved river valley between pine ridges, with the
// lake basin, the grass strip and the village bench flattened into it.
export function terrainAlt(x, y) {
  const dRiver = Math.abs(x - riverX(y));
  let h = 215 + Math.pow(Math.max(0, dRiver - 650) / 1500, 1.25) * 920;
  h += 85 * Math.sin(x / 620 + y / 900) + 55 * Math.sin(y / 430 - x / 1100);
  h += 110 * smooth(2600, 3900, Math.abs(x - 4050)) * (0.6 + 0.4 * Math.sin(y / 700));
  if (dRiver < 260) h = lerp(150, h, smooth(95, 260, dRiver));            // river channel
  const lakeD = ((x - LAKE.x) / LAKE.rx) ** 2 + ((y - LAKE.y) / LAKE.ry) ** 2;
  if (lakeD < 1.7) h = lerp(150, h, smooth(0.92, 1.7, lakeD));            // lake basin
  const stripD = Math.max(Math.abs(x - STRIP.x) / (STRIP.halfWid + 90),
                          Math.abs(y - STRIP.y) / (STRIP.halfLen + 130));
  if (stripD < 1.6) h = lerp(STRIP.alt, h, smooth(0.75, 1.6, stripD));   // strip bench
  const vilD = Math.hypot(x - VILLAGE.x, y - VILLAGE.y);
  if (vilD < 620) h = lerp(330, h, smooth(300, 620, vilD));               // village bench
  return clamp(h, 140, 1750);
}

export const inLake = (x, y) =>
  ((x - LAKE.x) / LAKE.rx) ** 2 + ((y - LAKE.y) / LAKE.ry) ** 2 < 0.94;
export const inRiver = (x, y) => Math.abs(x - riverX(y)) < 105;
export const overWater = (x, y) => inLake(x, y) || inRiver(x, y);
export const onStrip = (x, y) =>
  Math.abs(x - STRIP.x) < STRIP.halfWid && Math.abs(y - STRIP.y) < STRIP.halfLen;

// Surface the gear/floats would meet, and what kind it is.
export function surfaceAt(x, y) {
  if (overWater(x, y)) return { alt: WATER_ALT, kind: 'water' };
  if (onStrip(x, y)) return { alt: STRIP.alt, kind: 'strip' };
  return { alt: terrainAlt(x, y), kind: 'ground' };
}

// Village houses: fixed little roof blocks around the water tower.
export const HOUSES = [];
for (let i = 0; i < 26; i++) {
  const a = hash2(i, 7) * Math.PI * 2, r = 70 + hash2(i, 13) * 300;
  HOUSES.push({
    x: VILLAGE.x + Math.cos(a) * r, y: VILLAGE.y + Math.sin(a) * r * 0.8,
    w: 34 + hash2(i, 21) * 30, rot: hash2(i, 31) * 0.9 - 0.45,
    roof: ['#b5502e', '#8f4a33', '#c96a3a', '#7a5a44'][i % 4],
  });
}

const fire = (x, y, r) => ({ x, y, r, intensity: 1, out: false, born: 0 });

export const MISSIONS = [
  {
    id: 1, name: 'First Smoke', wind: 2, windDir: 0.6, fuel: 100, thermal: 0,
    brief: 'Two smoke columns east of the lake. Scoop low, drop true, come home.',
    start: { x: LAKE.x, y: 1280, alt: 720, heading: 0, speed: 96 },
    fires: () => [fire(riverX(4350) + 360, 4350, 95), fire(riverX(5250) - 430, 5250, 110)],
  },
  {
    id: 2, name: 'Ridge Fire', wind: 11, windDir: 2.2, fuel: 92, thermal: 1,
    brief: 'Four fires on the east ridge. Crosswind aloft, thermals over the flames.',
    start: { x: LAKE.x, y: 1280, alt: 880, heading: 0.2, speed: 100 },
    fires: () => [fire(5850, 3950, 100), fire(6250, 4650, 120),
                  fire(5750, 5350, 95), fire(6400, 6050, 125)],
  },
  {
    id: 3, name: 'Village Line', wind: 7, windDir: 1.1, fuel: 58, thermal: 0.5,
    brief: 'Fire is walking toward the village and its water tower. Fuel is tight: land on the strip.',
    start: { x: STRIP.x, y: STRIP.y - 300, alt: 640, heading: 0, speed: 92 },
    fires: () => [fire(4980, 5320, 105), fire(5480, 5780, 115), fire(4920, 5980, 90)],
  },
];
