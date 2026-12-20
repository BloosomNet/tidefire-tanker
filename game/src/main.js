// main.js — boot, keyboard/mouse input, the frame loop, mission switching and
// the seeded screenshot states (?shot=drop|title|scoop|debrief). Game rules
// live in flight.js, the valley in valley.js, drawing in render.js.
import { LAKE, STRIP, clamp, terrainAlt } from './valley.js';
import { dropWater, headingDeg, newState, step } from './flight.js';
import { render } from './render.js';
import { makeAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
document.getElementById('fallback').style.display = 'none';
const audio = makeAudio();

let state = null;   // set to the title scene below, once applyShot exists
const keys = new Set();
const mouse = { x: 0, y: 0, at: -1e9 };
const shot = new URLSearchParams(location.search).get('shot') || '';

// Small deterministic random for seeded screenshot particles.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}
function seedParticles(s, rand) {
  for (const f of s.fires) {
    if (f.out) continue;
    for (let i = 0; i < 38; i++) {
      const a = rand() * Math.PI * 2, rr = rand() * f.r;
      s.particles.push({ kind: 'smoke', x: f.x + Math.cos(a) * rr, y: f.y + Math.sin(a) * rr,
        alt: terrainAlt(f.x, f.y) + 90 + rand() * 680, vx: 4, vy: 2, valt: 150,
        life: 9, age: rand() * 3, size: 25 + rand() * 34 });
      s.particles.push({ kind: 'flame', x: f.x + Math.cos(a) * rr * 0.9,
        y: f.y + Math.sin(a) * rr * 0.9, alt: terrainAlt(f.x, f.y) + 16 + rand() * 46,
        vx: 0, vy: 0, valt: 70, life: 2, age: rand(), size: 19 + rand() * 24 });
    }
  }
}

function applyShot(name) {
  const rand = rng(20261220);
  if (name === 'drop') {
    // Southbound run at the first fire: river, lake shore and the grass strip
    // all sit beyond the smoke, tank doors open, curtain already falling.
    const s = newState(1), f = s.fires[0];
    Object.assign(s, { x: f.x + 310, y: f.y + 830, alt: 840, heading: Math.PI + 0.10,
      speed: 108, pitch: -0.05, bank: -0.10, throttle: 0.72, tank: 36, fuel: 76,
      hull: 94, time: 214, drops: 2, dropScore: 156, scoops: 3, hectares: 128,
      dropping: 1.0, vspeed: -320, prop: 1.2, seedShot: name,
      objective: 'DROP — line up on the smoke, Space over the fire',
      target: { x: f.x, y: f.y, label: 'FIRE' },
      message: 'Direct hit — the column collapses', messageT: 99 });
    for (let i = 0; i < 150; i++) {
      const t = 0.16 + 0.84 * i / 150, spread = (rand() - 0.5) * 110;
      s.particles.push({ kind: 'drop',
        x: s.x + (f.x - s.x) * t + Math.cos(s.heading) * spread * t,
        y: s.y + (f.y - s.y) * t - Math.sin(s.heading) * spread * t,
        alt: s.alt - 16 - t * (s.alt - terrainAlt(f.x, f.y) - 30), vx: 0, vy: 0, valt: -300, life: 3, age: rand() * 0.6,
        size: 7 + rand() * 10 });
    }
    for (let i = 0; i < 34; i++)
      s.particles.push({ kind: 'steam', x: f.x + (rand() - 0.5) * 220, y: f.y + (rand() - 0.5) * 220,
        alt: terrainAlt(f.x, f.y) + 50 + rand() * 260, vx: 0, vy: 0, valt: 90,
        life: 4, age: rand(), size: 22 + rand() * 24 });
    seedParticles(s, rand);
    return s;
  }
  if (name === 'scoop') {
    const s = newState(1);
    Object.assign(s, { x: LAKE.x - 60, y: 1120, alt: 240, heading: 0.04, speed: 94,
      pitch: 0.01, bank: 0.05, throttle: 0.82, tank: 34, fuel: 88, hull: 100,
      time: 96, scoops: 1, scooping: true, vspeed: -40, prop: 2.1, seedShot: name,
      objective: 'SCOOP — skim the lake low and straight',
      target: { x: LAKE.x, y: LAKE.y, label: 'LAKE' },
      message: 'Scooping — hold her straight, drag is building', messageT: 99 });
    for (let i = 0; i < 110; i++) {
      const side = i % 2 ? 1 : -1, t = rand();
      s.particles.push({ kind: 'spray', x: s.x + side * (18 + t * 130), y: s.y - t * 330,
        alt: 196 + Math.sin(t * Math.PI) * 90 + rand() * 26, vx: side * 20, vy: -16,
        valt: 60, life: 2, age: rand() * 0.5, size: 9 + rand() * 14 });
    }
    seedParticles(s, rand);
    return s;
  }
  if (name === 'debrief') {
    const s = newState(1);
    s.fires.forEach((f) => { f.out = true; f.intensity = 0; });
    Object.assign(s, { mode: 'debrief', x: STRIP.x, y: STRIP.y + 500, alt: 720, heading: 0,
      speed: 88, throttle: 0.4, tank: 12, fuel: 63, hull: 91, time: 402, drops: 5,
      dropScore: 388, scoops: 5, hectares: 342, finished: true, seedShot: name,
      verdict: 'Strip landing — sink 180 fpm, 9 m off centre, 78 kt (100/100)' });
    return s;
  }
  // title (default seed): cruising over the lake toward the first smoke.
  const s = newState(1);
  Object.assign(s, { mode: 'title', x: LAKE.x + 240, y: 2050, alt: 860, heading: 0.16,
    speed: 104, pitch: 0.03, bank: -0.14, throttle: 0.7, tank: 68, fuel: 92,
    hull: 100, prop: 0.8, seedShot: 'title' });
  seedParticles(s, rand);
  return s;
}
state = applyShot(shot || 'title');
if (!shot) state.seedShot = '';

function startMission(id) {
  state = newState(id);
  audio.unlock();
}
function toTitle() {
  state = applyShot('title');
  state.seedShot = '';
}

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  audio.unlock();
  if (k === '1' || k === '2' || k === '3') startMission(Number(k));
  else if (k === 'enter' && state.mode !== 'fly') toTitle();
  else if (k === 'r' && state.mode !== 'title') startMission(state.missionId);
  else if (k === 'p' && state.mode === 'fly') state.paused = !state.paused;
  else if (k === 'h') state.help = !state.help;
  else if (k === 'c') state.camera = state.camera === 'chase' ? 'low' : 'chase';
  else if (k === 'm') { state.muted = !state.muted; audio.setMuted(state.muted); }
  else if (k === ' ') dropWater(state, audio);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  mouse.y = ((e.clientY - r.top) / r.height) * 2 - 1;
  mouse.at = performance.now();
});
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) / r.width * 1280;
  const py = (e.clientY - r.top) / r.height * 800;
  if (state.mode === 'title') {
    for (let i = 0; i < 3; i++)
      if (px > 96 && px < 656 && py > 396 + i * 62 && py < 448 + i * 62) startMission(i + 1);
  } else if (state.mode === 'fly') dropWater(state, audio);
});

function readInput() {
  const keyBank = (keys.has('arrowright') || keys.has('d') ? 1 : 0) -
                  (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  const keyPitch = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  const mouseFresh = performance.now() - mouse.at < 2600 && state.mode === 'fly';
  return {
    bank: keyBank || (mouseFresh ? clamp(mouse.x * 1.7, -1, 1) : 0),
    pitch: keyPitch || (mouseFresh ? clamp(-mouse.y * 1.5, -1, 1) : 0),
    throttleUp: keys.has('w') || keys.has('shift'),
    throttleDown: keys.has('s') || keys.has('control'),
  };
}

// Live summary for automated playtests and debugging.
window.__tidefire = {};
function publish() {
  Object.assign(window.__tidefire, {
    mode: state.mode, mission: state.missionId, x: Math.round(state.x), y: Math.round(state.y),
    alt: Math.round(state.alt), speed: Math.round(state.speed),
    heading: Math.round(headingDeg(state)), throttle: +state.throttle.toFixed(2),
    tank: Math.round(state.tank), fuel: Math.round(state.fuel), hull: Math.round(state.hull),
    firesLive: state.fires.filter((f) => !f.out).length, objective: state.objective,
    scooping: state.scooping, stalled: state.stalled, onGround: state.onGround,
    time: +state.time.toFixed(1),
  });
}

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (state.mode === 'title') state.prop += dt * 18;
  if (!state.seedShot) {
    // Two physics substeps keep ground contact honest at low frame rates.
    step(state, readInput(), dt / 2, audio);
    step(state, readInput(), dt / 2, audio);
  }
  render(ctx, state);
  publish();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
