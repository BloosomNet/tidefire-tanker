// render.js — everything the pilot sees: golden-hour sky, pseudo-3D pine
// valley (terrain mesh, river, lake, strip, village, trees), smoke and water
// particles, the yellow amphibian in chase view, lit instruments, minimap,
// title / help / debrief panels. Canvas 2D only, no image assets.
import { LAKE, STRIP, VILLAGE, TOWER, HOUSES, MISSIONS, clamp, hash2, inLake, inRiver,
         onStrip, overWater, riverX, terrainAlt } from './valley.js';
import { headingDeg, score, stallSpeed, VNE } from './flight.js';

const W = 1280, H = 800, FOCAL = 780;
const FT = 0.3048;
let frame = 0;

function projector(s) {
  const fx = Math.sin(s.heading), fy = Math.cos(s.heading);
  const rx = Math.cos(s.heading), ry = -Math.sin(s.heading);
  const back = s.camera === 'low' ? 30 : 42;
  const camX = s.x - fx * back, camY = s.y - fy * back;
  const camAlt = s.alt + (s.camera === 'low' ? 26 : 62);
  const horizon = 302 - s.pitch * 400;
  const proj = (x, y, alt) => {
    const dx = x - camX, dy = y - camY;
    const d = dx * fx + dy * fy, l = dx * rx + dy * ry;
    if (d < 6) return null;
    return { x: W / 2 + (l / d) * FOCAL, y: horizon + ((camAlt - alt) * FT / d) * FOCAL, d };
  };
  return { proj, fx, fy, rx, ry, camX, camY, camAlt, horizon };
}

function poly(ctx, pts, fill) {
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}

function groundColour(s, x, y, alt, d, shade = 1) {
  let base;
  if (overWater(x, y) || Math.abs(x - riverX(y)) < 175) {
    const glint = hash2(Math.floor(x / 160), Math.floor(y / 160)) > 0.86;
    base = inLake(x, y) ? (glint ? [96, 170, 200] : [46, 127, 168])
                        : (glint ? [110, 186, 214] : [53, 147, 184]);
  } else if (onStrip(x, y)) base = [201, 177, 131];
  else {
    base = null;
    for (const f of s.fires) {
      const fd = Math.hypot(x - f.x, y - f.y);
      if (fd < f.r * 1.25) base = fd < f.r * 0.62 ? [58, 36, 28] : [92, 58, 38];
    }
    if (!base) {
      const cell = hash2(Math.floor(x / 95), Math.floor(y / 95));
      if (alt > 1400) base = [142, 132, 118];
      else if (alt > 1050) base = [98, 118, 80];
      else if (alt > 620) base = cell > 0.5 ? [60, 108, 60] : [52, 98, 56];
      else base = cell > 0.55 ? [76, 130, 66] : cell > 0.25 ? [64, 116, 60] : [92, 144, 72];
    }
  }
  const haze = clamp(d / 5200, 0, 0.55);
  const warm = [242, 178, 120];
  const c = base.map((v, i) => Math.round((v + (warm[i] - v) * haze * 0.72) * shade));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function drawSky(ctx, s, horizon) {
  const g = ctx.createLinearGradient(0, 0, 0, horizon + 130);
  g.addColorStop(0, '#35507e'); g.addColorStop(0.42, '#8d7aa8');
  g.addColorStop(0.74, '#f2a56b'); g.addColorStop(1, '#ffd9a0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, horizon + 140);
  // Sun low in the west; it slides across the sky as the heading changes.
  const sunBearing = -2.35;   // low in the south-west
  let rel = sunBearing - s.heading;
  while (rel > Math.PI) rel -= Math.PI * 2;
  while (rel < -Math.PI) rel += Math.PI * 2;
  const sunX = W / 2 + Math.tan(clamp(rel, -1.2, 1.2)) * FOCAL;
  const sunY = horizon - 92;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 260);
  glow.addColorStop(0, 'rgba(255,236,190,0.95)'); glow.addColorStop(0.25, 'rgba(255,196,120,0.55)');
  glow.addColorStop(1, 'rgba(255,180,110,0)');
  ctx.fillStyle = glow; ctx.fillRect(sunX - 280, sunY - 280, 560, 560);
  ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(sunX, sunY, 34, 0, 7); ctx.fill();
  for (let i = 0; i < 8; i++) {
    const cx = ((hash2(i, 3) * 1600 - s.heading * 320) % 1500 + 1500) % 1500 - 110;
    const cy = 40 + hash2(i, 5) * 130, cw = 46 + hash2(i, 9) * 70;
    ctx.fillStyle = 'rgba(255,220,185,0.50)';
    for (let puff = -2; puff <= 2; puff++) {
      ctx.beginPath();
      ctx.ellipse(cx + puff * cw * 0.55, cy + Math.abs(puff) * 5,
                  cw * (0.62 - Math.abs(puff) * 0.10), 11 + hash2(i, puff + 9) * 8, 0, 0, 7);
      ctx.fill();
    }
  }
  // Two hazy ridge lines behind the valley mesh.
  for (const [amp, base, col] of [[64, 6, 'rgba(92,84,120,0.75)'], [42, 26, 'rgba(70,84,96,0.9)']]) {
    ctx.beginPath(); ctx.moveTo(-40, horizon + 60);
    for (let x = -40; x <= W + 40; x += 40) {
      const y = horizon + base - amp * (0.55 + 0.45 * Math.sin(x / 230 + s.heading * 2.2 + amp));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W + 40, horizon + 60); ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  }
}

function drawTerrain(ctx, s, P) {
  const rows = [26, 44, 68, 100, 144, 202, 276, 370, 488, 634, 814, 1034, 1304, 1634, 2044, 2564, 3224, 4054, 5100, 6200];
  const cols = [-1.9, -1.55, -1.27, -1.03, -0.83, -0.65, -0.5, -0.38, -0.28, -0.19, -0.11, -0.04,
                0.04, 0.11, 0.19, 0.28, 0.38, 0.5, 0.65, 0.83, 1.03, 1.27, 1.55, 1.9];
  const grid = rows.map((d) => cols.map((c) => {
    const x = P.camX + P.fx * d + P.rx * c * d;
    const y = P.camY + P.fy * d + P.ry * c * d;
    const alt = overWater(x, y) ? 190 : terrainAlt(x, y);
    return { p: P.proj(x, y, alt), x, y, alt, d };
  }));
  for (let r = rows.length - 2; r >= 0; r--) {
    for (let c = 0; c < cols.length - 1; c++) {
      const a = grid[r][c], b = grid[r][c + 1], e = grid[r + 1][c + 1], f = grid[r + 1][c];
      if (!a.p || !b.p || !e.p || !f.p) continue;
      const mx = (a.x + e.x) / 2, my = (a.y + e.y) / 2;
      const shade = overWater(mx, my) ? 1 : clamp(1 + ((a.alt + b.alt) / 2 - (e.alt + f.alt) / 2) / 1100, 0.87, 1.11);
      poly(ctx, [f.p, e.p, b.p, a.p], groundColour(s, mx, my, (a.alt + e.alt) / 2, rows[r], shade));
    }
  }
  // Grass strip with threshold bars and centreline, drawn on the bench.
  const sc = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) =>
    P.proj(STRIP.x + sx * STRIP.halfWid, STRIP.y + sy * STRIP.halfLen, STRIP.alt + 2));
  if (sc.every(Boolean)) {
    poly(ctx, sc, '#d8c08e');
    ctx.strokeStyle = 'rgba(255,250,235,0.9)'; ctx.lineWidth = 3;
    for (let i = -6; i <= 6; i++) {
      const a = P.proj(STRIP.x, STRIP.y + i * 56 - 18, STRIP.alt + 3);
      const b = P.proj(STRIP.x, STRIP.y + i * 56 + 18, STRIP.alt + 3);
      if (a && b && a.d < 3200) { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    }
  }
}

function ring(ctx, P, x, y, alt, radius, colour, label) {
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const a = i / 40 * Math.PI * 2;
    const p = P.proj(x + Math.cos(a) * radius, y + Math.sin(a) * radius, alt + 6);
    if (p) pts.push(p);
  }
  if (pts.length < 8) return;
  ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.strokeStyle = colour; ctx.lineWidth = 7; ctx.setLineDash([16, 10]);
  ctx.lineDashOffset = -frame * 0.7; ctx.stroke(); ctx.setLineDash([]);
  const top = P.proj(x, y, alt + 430);
  const base = P.proj(x, y, alt);
  if (top && base && base.d < 4200 && label) {
    const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
    grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, colour);
    ctx.fillStyle = grad; ctx.globalAlpha = 0.20;
    ctx.fillRect(base.x - 7, top.y, 14, base.y - top.y); ctx.globalAlpha = 1;
    ctx.font = '800 21px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#10202e'; ctx.fillText(label, top.x + 2, top.y - 8);
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, top.x, top.y - 10);
  }
}

function drawTreesAndVillage(ctx, s, P) {
  const items = [];
  const cell = 95, R = 1750;
  const x0 = Math.floor((s.x - R) / cell), x1 = Math.floor((s.x + R) / cell);
  const y0 = Math.floor((s.y - R) / cell), y1 = Math.floor((s.y + R) / cell);
  for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
    const h = hash2(gx, gy);
    if (h > 0.64) continue;
    const x = gx * cell + h * 70, y = gy * cell + hash2(gy, gx) * 70;
    if (overWater(x, y) || onStrip(x, y)) continue;
    if (Math.hypot(x - VILLAGE.x, y - VILLAGE.y) < 330) continue;
    if (s.fires.some((f) => !f.out && Math.hypot(x - f.x, y - f.y) < f.r * 1.15)) continue;
    const alt = terrainAlt(x, y);
    if (alt > 1850) continue;
    const p = P.proj(x, y, alt);
    if (p && p.d > 40 && p.d < R && p.x > -80 && p.x < W + 80) items.push({ p, alt, h });
  }
  items.sort((a, b) => b.p.d - a.p.d);
  for (const { p, h } of items.slice(0, 540)) {
    const th = clamp(24 / p.d * FOCAL, 3, 130), tw = th * 0.42;
    ctx.fillStyle = h > 0.26 ? '#1f4d2e' : '#2a5d36';
    for (let tier = 0; tier < 3; tier++) {
      const wTier = tw * (1 - tier * 0.26), yBase = p.y - th * tier * 0.30;
      ctx.beginPath();
      ctx.moveTo(p.x - wTier / 2, yBase); ctx.lineTo(p.x + wTier / 2, yBase);
      ctx.lineTo(p.x, yBase - th * 0.52); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#5a3d28'; ctx.fillRect(p.x - 1.5, p.y - th * 0.10, 3, th * 0.10);
  }
  // Village roofs + water tower.
  const houses = HOUSES.map((hh) => ({ hh, p: P.proj(hh.x, hh.y, terrainAlt(hh.x, hh.y)) }))
    .filter((o) => o.p && o.p.d < 3600).sort((a, b) => b.p.d - a.p.d);
  for (const { hh, p } of houses) {
    const wpx = clamp(hh.w / p.d * FOCAL, 3, 90), hpx = wpx * 0.55;
    ctx.fillStyle = '#e8dcc4'; ctx.fillRect(p.x - wpx / 2, p.y - hpx * 0.7, wpx, hpx * 0.7);
    ctx.fillStyle = hh.roof;
    ctx.beginPath(); ctx.moveTo(p.x - wpx * 0.62, p.y - hpx * 0.7);
    ctx.lineTo(p.x, p.y - hpx * 1.35); ctx.lineTo(p.x + wpx * 0.62, p.y - hpx * 0.7);
    ctx.closePath(); ctx.fill();
  }
  const tp = P.proj(TOWER.x, TOWER.y, terrainAlt(TOWER.x, TOWER.y));
  if (tp && tp.d < 3600) {
    const th = clamp(46 / tp.d * FOCAL, 8, 150);
    ctx.strokeStyle = '#6b4a35'; ctx.lineWidth = Math.max(2, th * 0.05);
    ctx.beginPath(); ctx.moveTo(tp.x - th * 0.16, tp.y); ctx.lineTo(tp.x, tp.y - th * 0.78);
    ctx.lineTo(tp.x + th * 0.16, tp.y); ctx.stroke();
    ctx.fillStyle = '#9fb6c4';
    ctx.beginPath(); ctx.ellipse(tp.x, tp.y - th * 0.88, th * 0.30, th * 0.17, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#c9502e';
    ctx.beginPath(); ctx.moveTo(tp.x - th * 0.32, tp.y - th * 0.94);
    ctx.lineTo(tp.x, tp.y - th * 1.16); ctx.lineTo(tp.x + th * 0.32, tp.y - th * 0.94);
    ctx.closePath(); ctx.fill();
  }
}

function drawParticles(ctx, s, P) {
  const list = s.particles.map((p) => ({ p, q: P.proj(p.x, p.y, p.alt) }))
    .filter((o) => o.q && o.q.d > 12).sort((a, b) => b.q.d - a.q.d);
  for (const { p, q } of list) {
    const cap = p.kind === 'smoke' ? 62 : p.kind === 'steam' ? 52 : p.kind === 'flame' ? 38 : 24;
    const r = clamp(p.size / q.d * FOCAL * 0.5, 1.2, cap);
    const fade = 1 - p.age / p.life;
    if (p.kind === 'smoke') ctx.fillStyle = `rgba(70,68,78,${0.30 * fade})`;
    else if (p.kind === 'steam') ctx.fillStyle = `rgba(245,248,250,${0.30 * fade})`;
    else if (p.kind === 'flame') ctx.fillStyle = `rgba(255,${110 + Math.floor(90 * fade)},30,${0.85 * fade})`;
    else if (p.kind === 'drop') ctx.fillStyle = `rgba(190,228,250,${0.58 * fade})`;
    else ctx.fillStyle = `rgba(225,244,252,${0.8 * fade})`;
    ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 7); ctx.fill();
    if (p.kind === 'flame') {
      ctx.fillStyle = `rgba(255,214,90,${0.8 * fade})`;
      ctx.beginPath(); ctx.arc(q.x, q.y - r * 0.3, r * 0.45, 0, 7); ctx.fill();
    }
  }
  // Fire ground glow under each live fire.
  for (const f of s.fires) {
    if (f.out) continue;
    const p = P.proj(f.x, f.y, terrainAlt(f.x, f.y) + 8);
    if (!p || p.d > 4500) continue;
    const r = clamp(f.r / p.d * FOCAL, 4, 320);
    const pulse = 0.75 + 0.25 * Math.sin(frame * 0.22 + f.x);
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r);
    g.addColorStop(0, `rgba(255,170,60,${0.85 * pulse})`);
    g.addColorStop(0.55, 'rgba(232,84,32,0.55)'); g.addColorStop(1, 'rgba(180,50,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, r, r * 0.34, 0, 0, 7); ctx.fill();
  }
}

// The aeroplane, rear three-quarter chase view: high yellow wing, red tips and
// stripe, twin propellers, glass cockpit, and the twin floats it scoops with.
function drawPlane(ctx, s, P) {
  const cx = s.mode === 'title' ? 945 : W / 2;
  const cy = (s.camera === 'low' ? 548 : 528) - s.pitch * 55;
  const shakeX = s.shake ? (Math.random() - 0.5) * s.shake * 9 : 0;
  const shakeY = s.shake ? (Math.random() - 0.5) * s.shake * 7 : 0;
  ctx.save();
  ctx.translate(cx + shakeX, cy + shakeY);
  ctx.rotate(s.bank * 0.58);
  ctx.scale(0.86, 0.86);
  const wing = (dir) => {
    ctx.beginPath();
    ctx.moveTo(dir * 26, -38); ctx.lineTo(dir * 238, -58 + Math.abs(s.bank) * 8);
    ctx.lineTo(dir * 246, -34); ctx.lineTo(dir * 30, -6); ctx.closePath();
    const g = ctx.createLinearGradient(0, -60, 0, 0);
    g.addColorStop(0, '#ffd23e'); g.addColorStop(1, '#f0a51e');
    ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = 'rgba(120,70,10,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();                       // red tip band
    ctx.moveTo(dir * 204, -54); ctx.lineTo(dir * 238, -58 + Math.abs(s.bank) * 8);
    ctx.lineTo(dir * 246, -34); ctx.lineTo(dir * 210, -30); ctx.closePath();
    ctx.fillStyle = '#d63c26'; ctx.fill();
    ctx.fillStyle = dir < 0 ? '#ff4444' : '#33dd77';   // nav lights
    ctx.beginPath(); ctx.arc(dir * 244, -44, 5, 0, 7); ctx.fill();
  };
  wing(-1); wing(1);
  // Tailplane + fin behind the wing line.
  ctx.fillStyle = '#f5b81f';
  ctx.beginPath(); ctx.moveTo(-96, 66); ctx.lineTo(96, 66); ctx.lineTo(78, 84); ctx.lineTo(-78, 84);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d63c26';
  ctx.beginPath(); ctx.moveTo(-9, 84); ctx.lineTo(0, 6); ctx.lineTo(13, 84); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff6e0'; ctx.font = '800 15px system-ui, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('TF', 1, 62);
  // Fuselage: tapered body running away from the camera.
  const body = ctx.createLinearGradient(-46, 0, 46, 0);
  body.addColorStop(0, '#e8890c'); body.addColorStop(0.5, '#ffc93e'); body.addColorStop(1, '#e8890c');
  ctx.beginPath();
  ctx.moveTo(-30, -64); ctx.quadraticCurveTo(0, -86, 30, -64);
  ctx.lineTo(40, 26); ctx.quadraticCurveTo(34, 88, 12, 96);
  ctx.lineTo(-12, 96); ctx.quadraticCurveTo(-34, 88, -40, 26); ctx.closePath();
  ctx.fillStyle = body; ctx.fill();
  ctx.strokeStyle = 'rgba(120,70,10,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#d63c26'; ctx.fillRect(-39, 30, 78, 13);          // cheatline
  ctx.fillStyle = '#bfe3f2';                                          // cockpit glass
  ctx.beginPath(); ctx.ellipse(0, -52, 24, 17, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-8, -58, 9, 5, -0.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#7a4a12'; ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText('TIDEFIRE', 0, 66);
  // Engines + blurred prop discs on the wing.
  for (const dir of [-1, 1]) {
    const ex = dir * 104, ey = -34;
    ctx.fillStyle = 'rgba(240,240,245,0.30)';
    ctx.beginPath(); ctx.ellipse(ex, ey, 15, 52, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(60,60,70,0.75)'; ctx.lineWidth = 5;
    for (let b = 0; b < 3; b++) {
      const a = s.prop + b * Math.PI * 2 / 3;
      ctx.beginPath(); ctx.moveTo(ex, ey);
      ctx.lineTo(ex + Math.sin(a) * 13, ey + Math.cos(a) * 50); ctx.stroke();
    }
    ctx.fillStyle = '#c9502e';
    ctx.beginPath(); ctx.ellipse(ex, ey, 17, 21, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#5c2c16'; ctx.beginPath(); ctx.arc(ex, ey, 6, 0, 7); ctx.fill();
  }
  // Floats on struts — the scooping gear.
  for (const dir of [-1, 1]) {
    ctx.strokeStyle = '#8a5a20'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(dir * 26, 34); ctx.lineTo(dir * 74, 104);
    ctx.moveTo(dir * 30, 74); ctx.lineTo(dir * 74, 104); ctx.stroke();
    const fg = ctx.createLinearGradient(0, 96, 0, 128);
    fg.addColorStop(0, '#ffd23e'); fg.addColorStop(1, '#d63c26');
    ctx.beginPath();
    ctx.moveTo(dir * 52, 108); ctx.quadraticCurveTo(dir * 76, 92, dir * 98, 106);
    ctx.lineTo(dir * 94, 124); ctx.quadraticCurveTo(dir * 72, 134, dir * 54, 124);
    ctx.closePath(); ctx.fillStyle = fg; ctx.fill();
    ctx.strokeStyle = 'rgba(120,70,10,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
  // Water sheet leaving the belly doors, fanning toward the fire ahead.
  if (s.dropping > 0) {
    const live = s.fires.filter((f) => !f.out);
    const aimF = live.length ? live.reduce((a, b) =>
      Math.hypot(s.x - a.x, s.y - a.y) < Math.hypot(s.x - b.x, s.y - b.y) ? a : b) : null;
    const aim = aimF && P ? P.proj(aimF.x, aimF.y, terrainAlt(aimF.x, aimF.y) + 30) : null;
    const topY = cy + 78;
    const botX = aim ? clamp(aim.x, 180, W - 180) : cx;
    const botY = aim ? clamp(aim.y + 26, 300, 636) : 636;
    const grad = ctx.createLinearGradient(0, topY, 0, botY);
    grad.addColorStop(0, 'rgba(200,235,255,0.92)'); grad.addColorStop(1, 'rgba(140,205,245,0.16)');
    ctx.beginPath();
    ctx.moveTo(cx - 32, topY); ctx.lineTo(cx + 32, topY);
    ctx.lineTo(botX + 165, botY); ctx.lineTo(botX - 165, botY); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = 'rgba(235,250,255,0.85)'; ctx.lineWidth = 3;
    for (let i = -4; i <= 4; i++) {
      ctx.beginPath(); ctx.moveTo(cx + i * 8, topY + 6);
      ctx.quadraticCurveTo(cx + (botX - cx) * 0.5 + i * 20, (topY + botY) / 2,
                           botX + i * 38, botY - 8); ctx.stroke();
    }
  }
  if (s.scooping) {   // spray fans off both floats
    ctx.fillStyle = 'rgba(230,248,255,0.85)';
    for (const dir of [-1, 1]) for (let i = 0; i < 16; i++) {
      const t = (i + (frame % 5) / 5) / 16;
      ctx.beginPath();
      ctx.arc(cx + dir * (76 + t * 190), cy + 102 + t * 40 - Math.sin(t * Math.PI) * 46,
              3 + t * 9, 0, 7); ctx.fill();
    }
  }
}

function panel(ctx, x, y, w, h, r = 14) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(13,22,34,0.78)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.55)'; ctx.lineWidth = 2; ctx.stroke();
}
const txt = (ctx, str, x, y, size, colour = '#fff6e0', align = 'left', weight = 700) => {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.fillStyle = colour; ctx.fillText(str, x, y);
};

function dial(ctx, cx, cy, r, label, value, unit, frac, arcs) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7);
  ctx.fillStyle = '#101c2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.8)'; ctx.lineWidth = 3; ctx.stroke();
  for (const [a0, a1, col] of arcs) {
    ctx.beginPath(); ctx.arc(cx, cy, r - 7, Math.PI * 0.75 + a0 * Math.PI * 1.5,
                             Math.PI * 0.75 + a1 * Math.PI * 1.5);
    ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.stroke();
  }
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = '#cfe3f2'; ctx.lineWidth = i % 5 ? 2 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 16), cy + Math.sin(a) * (r - 16));
    ctx.lineTo(cx + Math.cos(a) * (r - 24), cy + Math.sin(a) * (r - 24)); ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = '#ffb03a'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(na) * (r - 18), cy + Math.sin(na) * (r - 18)); ctx.stroke();
  ctx.fillStyle = '#ffb03a'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, 7); ctx.fill();
  txt(ctx, label, cx, cy + r + 20, 15, '#ffd9a0', 'center', 800);
  txt(ctx, value, cx, cy + r - 12, 24, '#ffffff', 'center', 800);
  void unit;   // units live in the top-right readout; dials stay uncluttered
}

function gauge(ctx, x, y, w, h, label, pct, colour) {
  txt(ctx, label, x + w / 2, y - 8, 15, '#ffd9a0', 'center', 800);
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 7);
  ctx.fillStyle = '#101c2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  const fh = clamp(pct, 0, 100) / 100 * (h - 6);
  if (fh > 2) {
    ctx.beginPath(); ctx.roundRect(x + 3, y + h - 3 - fh, w - 6, fh, 5);
    ctx.fillStyle = pct < 22 && label !== 'WATER' ? '#e8452c' : colour; ctx.fill();
  }
  txt(ctx, `${Math.round(pct)}%`, x + w / 2, y + h + 21, 17, '#ffffff', 'center', 800);
}

function minimap(ctx, s, x, y, w, h) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10);
  ctx.fillStyle = '#1d3a2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.clip();
  const mx = (wx) => x + wx / 8000 * w, my = (wy) => y + h - wy / 8000 * h;
  ctx.strokeStyle = '#4db2d9'; ctx.lineWidth = Math.max(3, w / 55); ctx.beginPath();
  for (let wy = 0; wy <= 8000; wy += 200) {
    const px = mx(riverX(wy)), py = my(wy);
    wy ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.stroke();
  ctx.fillStyle = '#2e7fa8';
  ctx.beginPath(); ctx.ellipse(mx(LAKE.x), my(LAKE.y), LAKE.rx / 8000 * w, LAKE.ry / 8000 * h, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#d8c08e';
  ctx.fillRect(mx(STRIP.x) - 3, my(STRIP.y + STRIP.halfLen), 6, STRIP.halfLen * 2 / 8000 * h);
  ctx.fillStyle = '#f2d8a0';
  ctx.beginPath(); ctx.arc(mx(VILLAGE.x), my(VILLAGE.y), Math.max(4, w / 42), 0, 7); ctx.fill();
  for (const f of s.fires) {
    ctx.fillStyle = f.out ? '#7a8a7a' : (frame % 40 < 24 ? '#ff5a26' : '#ffb03a');
    ctx.beginPath(); ctx.arc(mx(f.x), my(f.y), Math.max(5, f.r / 8000 * w), 0, 7); ctx.fill();
    if (!f.out) { ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 2; ctx.stroke(); }
  }
  if (s.target) {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(mx(s.target.x), my(s.target.y), 11 + 3 * Math.sin(frame * 0.15), 0, 7); ctx.stroke();
  }
  ctx.save(); ctx.translate(mx(s.x), my(s.y)); ctx.rotate(s.heading);
  ctx.fillStyle = '#ffd23e'; ctx.strokeStyle = '#7a4a12'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9);
  ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  ctx.restore();
  txt(ctx, 'N', x + w - 16, y + 20, 16, '#ffffff', 'center', 800);
}

function drawHUD(ctx, s) {
  // Compass tape, top centre.
  const hdg = headingDeg(s);
  panel(ctx, 430, 14, 420, 52, 12);
  ctx.save(); ctx.beginPath(); ctx.roundRect(438, 18, 404, 44, 9); ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = Math.round((hdg + d) / 5) * 5;
    const off = ((deg - hdg + 540) % 360) - 180;
    const x = 640 + off * 3.1;
    const major = ((deg % 45) + 360) % 45 === 0;
    ctx.strokeStyle = major ? '#ffd9a0' : '#7fa6bd'; ctx.lineWidth = major ? 3 : 2;
    ctx.beginPath(); ctx.moveTo(x, 58); ctx.lineTo(x, major ? 38 : 46); ctx.stroke();
    if (major) {
      const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
      txt(ctx, names[((deg % 360) + 360) % 360] || `${((deg % 360) + 360) % 360}`, x, 34, 19, '#ffffff', 'center', 800);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffb03a';
  ctx.beginPath(); ctx.moveTo(630, 66); ctx.lineTo(650, 66); ctx.lineTo(640, 80); ctx.closePath(); ctx.fill();
  txt(ctx, `HDG ${String(Math.round(hdg)).padStart(3, '0')}°`, 640, 102, 21, '#ffffff', 'center', 800);

  // Objective banner, top left, with target distance + bearing arrow.
  panel(ctx, 18, 14, 392, 104, 14);
  txt(ctx, `MISSION ${s.missionId} · ${s.mission.name.toUpperCase()}`, 36, 44, 19, '#ffd9a0');
  txt(ctx, s.objective.split(' — ')[0], 36, 76, 27, '#ffffff', 'left', 800);
  if (s.target) {
    const d = Math.hypot(s.target.x - s.x, s.target.y - s.y);
    const bearing = Math.atan2(s.target.x - s.x, s.target.y - s.y);
    let rel = bearing - s.heading;
    txt(ctx, `${s.target.label} ${(d / 1000).toFixed(1)} km`, 36, 104, 20, '#bfe3f2');
    ctx.save(); ctx.translate(372, 82); ctx.rotate(rel);
    ctx.fillStyle = '#ffb03a';
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(10, 12); ctx.lineTo(0, 5); ctx.lineTo(-10, 12);
    ctx.closePath(); ctx.fill(); ctx.restore();
  } else txt(ctx, s.objective.split(' — ')[1] || '', 36, 104, 17, '#bfe3f2');

  // Big readouts, top right.
  panel(ctx, 1032, 14, 230, 132, 14);
  const rows = [['ALT', `${Math.round(s.alt)} ft`], ['SPD', `${Math.round(s.speed)} kt`],
                ['V/S', `${s.vspeed >= 0 ? '+' : ''}${Math.round(s.vspeed / 10) * 10} fpm`]];
  rows.forEach(([k, v], i) => {
    txt(ctx, k, 1052, 50 + i * 40, 19, '#ffd9a0', 'left', 800);
    txt(ctx, v, 1242, 52 + i * 40, 27, '#ffffff', 'right', 800);
  });

  if (s.message && s.messageT > 0) {
    ctx.font = '800 24px system-ui, sans-serif';
    const wpx = ctx.measureText(s.message).width + 44;
    panel(ctx, (W - wpx) / 2, 116, wpx, 46, 12);
    txt(ctx, s.message, W / 2, 147, 24, '#fff2cf', 'center', 800);
  }
  const warn = s.stalled ? 'STALL — NOSE DOWN, ADD POWER' :
               s.overspeed ? 'OVERSPEED — THROTTLE BACK' :
               s.fuel < 12 && s.mode === 'fly' ? 'LOW FUEL' : '';
  if (warn && frame % 50 < 36) {
    panel(ctx, 430, 176, 420, 50, 12);
    txt(ctx, warn, 640, 210, 26, '#ff7a5c', 'center', 800);
  }
  if (s.scooping) txt(ctx, 'SCOOPING…', 640, 262, 30, '#bfeaff', 'center', 800);

  // Instrument panel along the bottom.
  panel(ctx, 14, 640, 1252, 148, 16);
  dial(ctx, 108, 706, 52, 'ALTIMETER', `${Math.round(s.alt)}`, 'FEET', (s.alt % 2000) / 2000,
       [[0, 1, '#3f6d8f']]);
  dial(ctx, 248, 706, 52, 'AIRSPEED', `${Math.round(s.speed)}`, 'KNOTS', s.speed / 200,
       [[0, stallSpeed(s) / 200, '#e8452c'], [stallSpeed(s) / 200, 0.72, '#57c46a'],
        [0.72, VNE / 200, '#ffb03a'], [VNE / 200, 1, '#e8452c']]);
  // Artificial horizon.
  const hx = 392, hy = 706, hr = 52;
  ctx.save(); ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-s.bank); ctx.translate(0, s.pitch * 130);
  ctx.fillStyle = '#4d84b8'; ctx.fillRect(-hr - 20, -hr - 60, (hr + 20) * 2, hr + 60);
  ctx.fillStyle = '#8a6a42'; ctx.fillRect(-hr - 20, 0, (hr + 20) * 2, hr + 60);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(-hr - 20, -2, (hr + 20) * 2, 4);
  ctx.restore();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7);
  ctx.strokeStyle = 'rgba(255,196,110,0.8)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hx - 34, hy); ctx.lineTo(hx - 10, hy); ctx.lineTo(hx, hy + 8);
  ctx.lineTo(hx + 10, hy); ctx.lineTo(hx + 34, hy); ctx.stroke();
  txt(ctx, 'HORIZON', hx, hy + hr + 20, 15, '#ffd9a0', 'center', 800);
  // Throttle + gauges.
  txt(ctx, 'THROTTLE', 520, 668, 15, '#ffd9a0', 'center', 800);
  ctx.beginPath(); ctx.roundRect(478, 678, 84, 20, 8); ctx.fillStyle = '#101c2a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.roundRect(481, 681, 78 * s.throttle, 14, 6);
  ctx.fillStyle = '#ffb03a'; ctx.fill();
  txt(ctx, `${Math.round(s.throttle * 100)}%`, 520, 726, 20, '#ffffff', 'center', 800);
  txt(ctx, s.onGround ? 'ON GROUND' : s.scooping ? 'FLOATS IN' : 'AIRBORNE', 520, 756, 15,
      s.scooping ? '#bfeaff' : '#9fc6dd', 'center', 800);
  gauge(ctx, 592, 676, 52, 76, 'FUEL', s.fuel, '#57c46a');
  gauge(ctx, 668, 676, 52, 76, 'HULL', s.hull, '#e8a13a');
  gauge(ctx, 744, 676, 58, 76, 'WATER', s.tank, '#4db2d9');
  const live = s.fires.filter((f) => !f.out).length;
  txt(ctx, 'FIRES', 868, 668, 15, '#ffd9a0', 'center', 800);
  txt(ctx, `${live}`, 868, 712, 42, live ? '#ff7a5c' : '#57c46a', 'center', 800);
  txt(ctx, live === 1 ? 'still burning' : 'still burning', 868, 740, 15, '#9fc6dd', 'center');
  txt(ctx, `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, '0')}`,
      868, 768, 19, '#ffffff', 'center', 800);
  minimap(ctx, s, 936, 652, 314, 124);
  txt(ctx, 'VALLEY MAP', 1093, 668, 0, '#000', 'center');   // (label sits in map corner below)
  txt(ctx, 'MAP', 956, 672, 14, '#ffd9a0', 'left', 800);
}

function controlsLines(ctx, x, y, size = 19, gap = 30) {
  const lines = [
    ['W / S or Shift / Ctrl', 'throttle'], ['↑ ↓ or mouse', 'pitch'],
    ['← → or A / D', 'banked turn'], ['SPACE', 'drop the tank'],
    ['Skim the lake low', 'scoop water'], ['P pause · R restart', 'H help · C camera · M mute'],
  ];
  lines.forEach(([k, v], i) => {
    txt(ctx, k, x, y + i * gap, size, '#ffd9a0', 'left', 800);
    txt(ctx, v, x + 262, y + i * gap, size, '#eaf4fb');
  });
}

function drawTitle(ctx, s) {
  panel(ctx, 56, 120, 640, 560, 20);
  txt(ctx, 'TIDEFIRE', 96, 216, 84, '#ffd23e', 'left', 800);
  txt(ctx, 'TANKER', 96, 292, 84, '#ff7a3c', 'left', 800);
  txt(ctx, 'Amphibious firefighting over a pine valley at golden hour.', 96, 332, 21, '#eaf4fb');
  txt(ctx, 'Scoop the lake. Drop on the smoke. Land her home.', 96, 362, 21, '#bfe3f2', 'left', 800);
  MISSIONS.forEach((m, i) => {
    const y = 396 + i * 62;
    ctx.beginPath(); ctx.roundRect(96, y, 560, 52, 10);
    ctx.fillStyle = 'rgba(255,210,62,0.14)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,110,0.65)'; ctx.lineWidth = 2; ctx.stroke();
    txt(ctx, `${m.id}`, 122, y + 37, 30, '#ffd23e', 'center', 800);
    txt(ctx, m.name, 156, y + 34, 24, '#ffffff', 'left', 800);
    txt(ctx, m.id === 1 ? '2 fires · calm' : m.id === 2 ? '4 fires · crosswind + thermals' : 'village line · tight fuel',
        640, y + 34, 18, '#bfe3f2', 'right');
  });
  txt(ctx, 'Press 1, 2 or 3 — or click a mission', 96, 612, 22, '#fff2cf', 'left', 800);
  txt(ctx, 'W/S throttle · arrows bank & pitch · SPACE drop · H help', 96, 646, 18, '#9fc6dd');
}

function drawDebrief(ctx, s) {
  const sc = score(s);
  panel(ctx, 70, 108, 660, 584, 20);
  txt(ctx, s.crash ? 'DOWN IN THE VALLEY' : 'MISSION DEBRIEF', 110, 176, 46,
      s.crash ? '#ff7a5c' : '#ffd23e', 'left', 800);
  txt(ctx, s.mission.name, 110, 212, 21, '#ffd9a0', 'left', 800);
  txt(ctx, s.verdict || 'Flight ended', 110, 240, 18, '#bfe3f2');
  sc.rows.forEach(([k, v, pts], i) => {
    const y = 292 + i * 50;
    txt(ctx, k, 110, y, 23, '#eaf4fb');
    txt(ctx, v, 520, y, 23, '#ffd9a0', 'right', 800);
    txt(ctx, `${pts}`, 690, y, 23, '#ffffff', 'right', 800);
    ctx.strokeStyle = 'rgba(255,196,110,0.25)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(110, y + 14); ctx.lineTo(690, y + 14); ctx.stroke();
  });
  txt(ctx, 'TOTAL', 110, 618, 30, '#ffd9a0', 'left', 800);
  txt(ctx, `${sc.total}`, 690, 622, 44, '#ffd23e', 'right', 800);
  txt(ctx, 'R fly it again · 1-3 pick a mission · Enter title', 110, 662, 19, '#9fc6dd');
  panel(ctx, 766, 108, 444, 584, 20);
  txt(ctx, 'VALLEY AFTER ACTION', 988, 158, 24, '#ffd9a0', 'center', 800);
  minimap(ctx, s, 796, 182, 384, 384);
  txt(ctx, 'Grey dots: fires out · orange: still burning', 988, 604, 18, '#bfe3f2', 'center');
  txt(ctx, `Drops ${s.drops} · Scoops ${s.scoops} · Tank ${Math.round(s.tank)}%`, 988, 640, 19, '#eaf4fb', 'center');
}

export function render(ctx, s) {
  frame++;
  const P = projector(s);
  drawSky(ctx, s, P.horizon);
  ctx.save();
  // The world rolls gently against the bank; the aeroplane banks harder.
  ctx.translate(W / 2, 430); ctx.rotate(-s.bank * 0.42); ctx.translate(-W / 2, -430);
  const shake = s.shake ? (Math.random() - 0.5) * s.shake * 6 : 0;
  ctx.translate(shake, shake * 0.6);
  drawTerrain(ctx, s, P);
  drawTreesAndVillage(ctx, s, P);
  // Target rings: scoop lane on the lake, each live fire, the strip.
  if (s.mode === 'fly' && (s.tank < 22 || s.scooping) && s.fires.some((f) => !f.out))
    ring(ctx, P, LAKE.x, LAKE.y + 260, 205, 390, '#7fe0ff', 'SCOOP LANE');
  if (s.mode === 'fly') for (const f of s.fires) if (!f.out)
    ring(ctx, P, f.x, f.y, terrainAlt(f.x, f.y), f.r + 60, '#ff8a3c',
         s.target && s.target.label === 'FIRE' ? 'DROP ZONE' : '');
  if (s.mode === 'fly' && s.fires.every((f) => f.out))
    ring(ctx, P, STRIP.x, STRIP.y, STRIP.alt, 300, '#8dff9a', 'LAND HERE');
  drawParticles(ctx, s, P);
  // Soft shadow under the aeroplane.
  const sh = P.proj(s.x, s.y, Math.min(s.alt - 10, terrainAlt(s.x, s.y) + 4));
  if (sh && sh.d < 300) {
    ctx.fillStyle = 'rgba(20,30,20,0.30)';
    ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 120, 20, 0, 0, 7); ctx.fill();
  }
  ctx.restore();
  drawPlane(ctx, s, P);
  // Warm vignette to hold the golden-hour grade together.
  const vg = ctx.createRadialGradient(640, 400, 420, 640, 400, 880);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(24,14,26,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

  if (s.mode === 'title') { drawTitle(ctx, s); return; }
  if (s.mode === 'debrief') { drawDebrief(ctx, s); return; }
  drawHUD(ctx, s);
  if (s.help) {
    panel(ctx, 330, 150, 620, 470, 18);
    txt(ctx, 'HOW TO FLY THE TANKER', 640, 212, 34, '#ffd23e', 'center', 800);
    controlsLines(ctx, 386, 268, 20, 38);
    txt(ctx, 'Full tank = heavy: climb fades, stall speed rises.', 640, 522, 19, '#bfe3f2', 'center');
    txt(ctx, 'Drop low and slow, lead the fire a little. H to close.', 640, 552, 19, '#bfe3f2', 'center');
  }
  if (s.paused) {
    panel(ctx, 470, 320, 340, 110, 16);
    txt(ctx, 'PAUSED', 640, 372, 42, '#ffd23e', 'center', 800);
    txt(ctx, 'P to resume', 640, 406, 19, '#bfe3f2', 'center');
  }
}
