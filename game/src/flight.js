// flight.js — the aeroplane and the fire: throttle/pitch/bank model, stall and
// overspeed, tank weight and drag, scooping, dropping, fire spread, hull
// damage and the landing verdict. No drawing here; render.js reads the state.
import { MISSIONS, STRIP, LAKE, WATER_ALT, clamp, dist2, overWater, surfaceAt, terrainAlt } from './valley.js';

export const STALL_BASE = 62;      // knots, empty tank
export const VNE = 178;            // never-exceed speed, knots

export function newState(missionId) {
  const m = MISSIONS[missionId - 1];
  return {
    mode: 'fly', mission: m, missionId, time: 0, paused: false, help: false,
    camera: 'chase', muted: false, message: '', messageT: 0,
    x: m.start.x, y: m.start.y, alt: m.start.alt, heading: m.start.heading,
    speed: m.start.speed, pitch: 0.02, bank: 0, throttle: 0.66, vspeed: 0,
    tank: 0, fuel: m.fuel, hull: 100, scooping: false, dropping: 0,
    stalled: false, overspeed: false, onGround: false, verdict: '',
    fires: m.fires(), drops: 0, dropScore: 0, scoops: 0, hectares: 0,
    particles: [], shake: 0, prop: 0, finished: false, crash: false,
    objective: '', target: null, seedShot: '',
  };
}

export const stallSpeed = (s) => STALL_BASE + s.tank * 0.14;
export const headingDeg = (s) => ((s.heading * 180 / Math.PI) % 360 + 360) % 360;
export const agl = (s) => s.alt - surfaceAt(s.x, s.y).alt;

function say(s, text) { s.message = text; s.messageT = 3.2; }

function spawn(s, kind, x, y, alt, vx, vy, valt, life, size) {
  if (s.particles.length > 900) s.particles.splice(0, 60);
  s.particles.push({ kind, x, y, alt, vx, vy, valt, life, age: 0, size });
}

// Release the tank: a falling curtain ahead of the floats. Where it lands
// depends on speed and height, so a fast high drop walks past the fire.
export function dropWater(s, audio) {
  if (s.mode !== 'fly' || s.onGround) return;
  if (s.tank < 4) { say(s, 'Tank is empty — scoop low over the lake first'); return; }
  const lead = clamp(s.speed * 2.1 + Math.max(0, agl(s)) * 0.55, 120, 620);
  const ix = s.x + Math.sin(s.heading) * lead, iy = s.y + Math.cos(s.heading) * lead;
  const amount = s.tank;
  s.dropping = 1.1; s.drops++;
  for (let i = 0; i < 130; i++) {
    const t = i / 130, spread = (Math.random() - 0.5) * 90;
    const px = s.x + Math.sin(s.heading) * lead * t + Math.cos(s.heading) * spread;
    const py = s.y + Math.cos(s.heading) * lead * t - Math.sin(s.heading) * spread;
    spawn(s, 'drop', px, py, s.alt - 12 - t * Math.max(30, agl(s)) * 0.82,
          Math.sin(s.heading) * 14, Math.cos(s.heading) * 14, -260 - Math.random() * 160,
          1.5 + Math.random(), 7 + Math.random() * 13);
  }
  let best = 0;
  for (const f of s.fires) {
    if (f.out) continue;
    const d = Math.sqrt(dist2(ix, iy, f.x, f.y));
    const hit = clamp(1 - d / (f.r + 300), 0, 1) * (amount / 100);
    if (hit > 0.03) {
      f.intensity -= hit * 0.88;
      s.hectares += hit * f.r * 0.9;
      best = Math.max(best, hit);
      for (let i = 0; i < 26; i++)
        spawn(s, 'steam', f.x + (Math.random() - 0.5) * f.r * 2, f.y + (Math.random() - 0.5) * f.r * 2,
              terrainAlt(f.x, f.y) + 40 + Math.random() * 130, 0, 0, 95, 2.4, 26 + Math.random() * 30);
      if (f.intensity <= 0.02 && !f.out) {
        f.out = true; f.intensity = 0;
        say(s, s.fires.every((g) => g.out) ? 'All fires out — land on the grass strip' : 'Fire knocked down!');
      }
    }
  }
  s.dropScore += Math.round(best * 100);
  say(s, best > 0.55 ? 'Direct hit — the column collapses' :
         best > 0.18 ? 'Good splash on the flank' :
         best > 0.03 ? 'Only the edge got wet' : 'Missed — lead the fire less, fly lower');
  s.tank = 0;
  if (audio) audio.drop();
}

function damage(s, amount, why) {
  s.hull = clamp(s.hull - amount, 0, 100);
  s.shake = Math.min(1, s.shake + amount / 28);
  if (amount > 2) say(s, why);
  if (s.hull <= 0 && !s.finished) { s.finished = true; s.crash = true; s.mode = 'debrief'; s.verdict = 'Hull gone — the valley keeps the aeroplane'; }
}

function landVerdict(s, kind, sinkFpm, centre) {
  const gentle = sinkFpm > -260, centred = centre < 22, slow = s.speed < 96;
  const score = (gentle ? 40 : 12) + (centred ? 35 : 10) + (slow ? 25 : 8);
  s.verdict = (kind === 'water' ? 'Water landing' : kind === 'strip' ? 'Strip landing' : 'Field landing') +
    ` — sink ${Math.abs(Math.round(sinkFpm))} fpm, ${Math.round(centre)} m off centre, ${Math.round(s.speed)} kt (${score}/100)`;
  return score;
}

export function step(s, input, dt, audio) {
  if (s.paused || s.mode !== 'fly') return;
  s.time += dt;
  if (s.messageT > 0) s.messageT -= dt;
  s.prop += dt * (6 + s.throttle * 46);
  s.shake = Math.max(0, s.shake - dt * 1.6);
  if (s.dropping > 0) s.dropping -= dt;

  // --- controls: keys, with mouse steer blended in by main.js -------------
  if (input.throttleUp) s.throttle = clamp(s.throttle + dt * 0.55, 0, 1);
  if (input.throttleDown) s.throttle = clamp(s.throttle - dt * 0.55, 0, 1);
  const bankTarget = clamp(input.bank, -1, 1) * 0.92;
  const pitchTarget = clamp(input.pitch, -1, 1) * 0.34;
  s.bank += (bankTarget - s.bank) * Math.min(1, dt * 3.4);
  s.pitch += (pitchTarget - s.pitch) * Math.min(1, dt * 2.6);

  const surf = surfaceAt(s.x, s.y);
  const height = s.alt - surf.alt;
  s.stalled = !s.onGround && s.speed < stallSpeed(s);
  s.overspeed = s.speed > VNE;

  // --- speed: thrust vs drag, gravity along the flight path, tank weight --
  const engine = s.fuel > 0 ? s.throttle : 0;
  const targetSpeed = 42 + engine * 96 - s.tank * 0.17 - (s.scooping ? 16 : 0)
                      - Math.abs(s.bank) * 9;
  const accel = (targetSpeed - s.speed) * 0.16 - Math.sin(s.pitch) * 34;
  s.speed = clamp(s.speed + accel * dt, 0, 215);
  if (s.fuel > 0) s.fuel = clamp(s.fuel - dt * (0.10 + s.throttle * 0.30), 0, 100);
  if (s.fuel <= 0 && !s.onGround) say(s, 'Fuel dry — glide to the strip or the lake');

  // --- turn: banked, slower when slow; wind pushes the track --------------
  if (!s.onGround) {
    const turn = Math.tan(s.bank) * 9.81 / Math.max(28, s.speed * 0.514);
    s.heading += clamp(turn, -0.55, 0.55) * dt;
  } else {
    s.heading += input.bank * dt * 0.35 * clamp(s.speed / 60, 0, 1);
  }
  const mps = s.speed * 0.514;
  const windX = Math.sin(s.mission.windDir) * s.mission.wind * 0.514;
  const windY = Math.cos(s.mission.windDir) * s.mission.wind * 0.514;
  s.x = clamp(s.x + (Math.sin(s.heading) * mps + (s.onGround ? 0 : windX)) * dt, 250, 7750);
  s.y = clamp(s.y + (Math.cos(s.heading) * mps + (s.onGround ? 0 : windY)) * dt, 250, 7750);

  // --- climb / sink, stall break, fire thermals ---------------------------
  let climb = Math.sin(s.pitch) * mps * 2.05;              // feet per second, arcade-scaled
  climb += (engine * 8.5 - 3.6 - s.tank * 0.045) * clamp(s.speed / 95, 0, 1.25);
  if (height < 95 && s.pitch > 0) climb += 5.5 * (1 - height / 95);   // ground-effect flare
  if (s.stalled) { climb -= 14; s.pitch += (-0.30 - s.pitch) * dt * 1.8; }
  for (const f of s.fires) {
    if (f.out || !s.mission.thermal) continue;
    const d = Math.sqrt(dist2(s.x, s.y, f.x, f.y));
    if (d < f.r + 190 && height < 1250) climb += s.mission.thermal * 13 * (1 - d / (f.r + 190));
  }
  s.vspeed = climb * 60;
  if (!s.onGround) s.alt += climb * dt;

  // --- scooping: floats kissing the lake at speed fill the tank -----------
  const wasScooping = s.scooping;
  s.scooping = !s.onGround && overWater(s.x, s.y) && height < 82 && height > -6 &&
               s.speed > 66 && s.speed < 132 && s.tank < 100 && s.throttle > 0.5;
  if (s.scooping) {
    s.tank = clamp(s.tank + dt * 30, 0, 100);
    if (!wasScooping) { s.scoops++; say(s, 'Scooping — hold her straight, drag is building'); if (audio) audio.scoop(true); }
    for (let i = 0; i < 5; i++) {
      const side = i % 2 ? 1 : -1;
      spawn(s, 'spray', s.x + Math.cos(s.heading) * side * 16, s.y - Math.sin(s.heading) * side * 16,
            WATER_ALT + 6, Math.cos(s.heading) * side * 26 - Math.sin(s.heading) * 18,
            -Math.sin(s.heading) * side * 26 - Math.cos(s.heading) * 18,
            120 + Math.random() * 130, 0.85, 8 + Math.random() * 11);
    }
    if (s.tank >= 100) say(s, 'Tank full — climb out gently, she is heavy now');
  } else if (wasScooping && audio) audio.scoop(false);

  // --- ground contact, damage, landing ------------------------------------
  const nowSurf = surfaceAt(s.x, s.y);
  if (!s.onGround && s.alt <= nowSurf.alt + 4) {
    const sink = s.vspeed;
    const centre = nowSurf.kind === 'strip' ? Math.abs(s.x - STRIP.x) : 30;
    const okSurface = nowSurf.kind !== 'ground';
    if (sink < -720 || (!okSurface && s.speed > 88) || s.bank > 0.55 || s.bank < -0.55) {
      damage(s, sink < -1150 ? 100 : 34, okSurface ? 'Hard arrival — floats and hull took it' : 'Terrain strike!');
      if (audio) audio.thud();
      if (s.hull > 0) { s.alt = nowSurf.alt + 26; s.speed = Math.max(66, s.speed * 0.82); s.pitch = 0.10; }
    } else if (s.speed < 128) {
      s.onGround = true; s.alt = nowSurf.alt + 4; s.pitch = 0.02; s.bank *= 0.4;
      landVerdict(s, nowSurf.kind, sink, centre);
      say(s, s.verdict);
      if (audio) audio.thud();
      if (nowSurf.kind === 'ground') damage(s, 9, 'Rough field — gear and floats scraped');
    } else {
      s.alt = nowSurf.alt + 8; s.pitch = Math.max(s.pitch, 0.06);   // skip back off the water
      damage(s, 4, 'Too fast — she skipped off the surface');
    }
  }
  if (s.onGround) {
    s.alt = surfaceAt(s.x, s.y).alt + 4;
    s.speed = Math.max(0, s.speed - dt * (s.throttle > 0.72 && s.fuel > 0 ? -13 : 15));
    if (s.speed > 74 && s.throttle > 0.72 && input.pitch > 0.25) {
      s.onGround = false; s.alt += 16; say(s, 'Airborne again');
    } else if (s.speed < 3) {
      s.finished = true; s.mode = 'debrief';
    }
  }
  if (s.overspeed) { s.shake = Math.min(1, s.shake + dt * 2.2); damage(s, dt * 1.1, 'Overspeed — airframe complaining'); }
  if (s.stalled && audio) audio.buzzer();

  // --- fire spread + smoke/flame particles --------------------------------
  let spawned = 0;
  for (const f of s.fires) {
    if (f.out) continue;
    f.r = Math.min(300, f.r + dt * 0.85 * f.intensity);
    f.intensity = clamp(f.intensity + dt * 0.004, 0, 1.35);
    if (f.r > 235 && s.fires.length < s.mission.fires().length + 2 && spawned === 0) {
      const a = Math.random() * Math.PI * 2;
      s.fires.push({ x: clamp(f.x + Math.cos(a) * 340, 400, 7600), y: clamp(f.y + Math.sin(a) * 340, 400, 7600),
                     r: 70, intensity: 0.8, out: false, born: s.time });
      f.r = 180; spawned++;
      say(s, 'The fire jumped — a new smoke column is up');
    }
    if (Math.random() < dt * 22) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * f.r;
      spawn(s, 'smoke', f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr,
            terrainAlt(f.x, f.y) + 60, windX * 2.4, windY * 2.4, 150 + Math.random() * 90,
            4.5 + Math.random() * 2, 30 + Math.random() * 42);
    }
    if (Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2, rr = Math.random() * f.r * 0.92;
      spawn(s, 'flame', f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr,
            terrainAlt(f.x, f.y) + 14, 0, 0, 55 + Math.random() * 60, 0.7, 13 + Math.random() * 17);
    }
  }
  for (const p of s.particles) {
    p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.alt += p.valt * dt;
    if (p.kind === 'drop' || p.kind === 'spray') p.valt -= 330 * dt;
    if (p.kind === 'smoke') p.size += dt * 15;
  }
  s.particles = s.particles.filter((p) => p.age < p.life && p.alt > 90);

  // --- objective banner -----------------------------------------------------
  const live = s.fires.filter((f) => !f.out);
  if (s.onGround) { s.objective = 'Rolling out — throttle up and pull to fly again'; s.target = null; }
  else if (live.length && s.tank < 22) {
    s.objective = 'SCOOP — skim the lake low and straight';
    s.target = { x: LAKE.x, y: LAKE.y, label: 'LAKE' };
  } else if (live.length) {
    const f = live.reduce((a, b) => dist2(s.x, s.y, a.x, a.y) < dist2(s.x, s.y, b.x, b.y) ? a : b);
    s.objective = 'DROP — line up on the smoke, Space over the fire';
    s.target = { x: f.x, y: f.y, label: 'FIRE' };
  } else {
    s.objective = 'LAND — grass strip by the river, slow and centred';
    s.target = { x: STRIP.x, y: STRIP.y, label: 'STRIP' };
  }
  if (audio) audio.frame(s);
}

export function score(s) {
  const firesOut = s.fires.filter((f) => f.out).length;
  const rows = [
    ['Fires knocked down', `${firesOut} / ${s.fires.length}`, firesOut * 400],
    ['Hectares saved', `${Math.round(s.hectares)} ha`, Math.round(s.hectares * 2)],
    ['Drop accuracy', s.drops ? `${Math.round(s.dropScore / s.drops)}% avg` : 'no drops', s.dropScore * 3],
    ['Fuel remaining', `${Math.round(s.fuel)}%`, Math.round(s.fuel * 4)],
    ['Hull remaining', `${Math.round(s.hull)}%`, Math.round(s.hull * 4)],
    ['Time aloft', `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`,
     Math.max(0, 600 - Math.round(s.time))],
  ];
  return { rows, total: rows.reduce((a, r) => a + r[2], 0), firesOut };
}
