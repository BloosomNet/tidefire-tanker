// audio.js — WebAudio synthesis only: twin-engine hum that follows the
// throttle, scoop rush, drop whoosh, fire crackle by distance, stall buzzer
// and landing thud. Created lazily on the first key press or click; M mutes.
export function makeAudio() {
  let ctx = null, master, engineOsc, engineGain, noiseGain, scoopGain, buzzAt = 0;
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
    const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 420;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(low).connect(engineGain).connect(master); engineOsc.start();
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const mkNoise = (freq, q) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(master); src.start();
      return g;
    };
    noiseGain = mkNoise(900, 0.6);    // wind + fire crackle bed
    scoopGain = mkNoise(2400, 0.8);   // water rush on the floats
    return true;
  }
  const ramp = (param, v, t = 0.12) => { if (ctx) param.linearRampToValueAtTime(v, ctx.currentTime + t); };
  return {
    unlock() { ensure(); },
    setMuted(m) { if (ctx) ramp(master.gain, m ? 0 : 0.5, 0.05); },
    frame(s) {
      if (!ctx) return;
      const on = s.mode === 'fly' && s.fuel > 0;
      ramp(engineGain.gain, on ? 0.028 + s.throttle * 0.075 : 0);
      if (on) ramp(engineOsc.frequency, 52 + s.throttle * 88 + s.speed * 0.12);
      let crackle = 0;
      for (const f of s.fires) if (!f.out) {
        const d = Math.hypot(s.x - f.x, s.y - f.y);
        crackle = Math.max(crackle, Math.max(0, 1 - d / 1500) * 0.10);
      }
      ramp(noiseGain.gain, s.mode === 'fly' ? 0.012 + s.speed / 9000 + crackle : 0);
    },
    scoop(on) { if (ctx) ramp(scoopGain.gain, on ? 0.16 : 0, on ? 0.2 : 0.35); },
    drop() {
      if (!ensure()) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(620, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(150, ctx.currentTime + 0.75);
      g.gain.setValueAtTime(0.14, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
      o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + 0.85);
    },
    buzzer() {
      if (!ctx || ctx.currentTime - buzzAt < 0.42) return;
      buzzAt = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = 185;
      g.gain.setValueAtTime(0.045, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + 0.2);
    },
    thud() {
      if (!ensure()) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(96, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.32);
      g.gain.setValueAtTime(0.30, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
      o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + 0.4);
    },
  };
}
