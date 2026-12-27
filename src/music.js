// A small groove played by the browser itself. No files, no samples.
// 102 beats a minute, which is also the tempo the robot dances to.
const BPM = 102, STEP = 60 / BPM / 4;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// D minor 9, G 9, C major 9, A minor 9
const CHORDS = [[50, 53, 57, 60, 64], [43, 53, 57, 59, 62], [48, 52, 55, 59, 62], [45, 55, 57, 60, 64]];
const BASS = [[0, 0], [3, 12], [6, 0], [10, 7], [11, 12], [14, 10]];
const TUNE = [[0, 76], [3, 74], [6, 72], [10, 69], [16, 72], [19, 74], [22, 76], [26, 79], [32, 76], [35, 74], [38, 71], [42, 67], [48, 69], [54, 72], [58, 74]];

export function makeSound() {
  let ctx = null, out, noise, timer = 0, next = 0, step = 0, playing = false, live = false, hum = null, fx;
  const env = (g, t, a, peak, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const tone = (t, f, { type = 'sine', peak = 0.2, a = 0.005, d = 0.3, to, cut, bus = out } = {}) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d * 0.6);
    env(g, t, a, peak, d);
    let last = o;
    if (cut) { const b = ctx.createBiquadFilter(); b.type = 'lowpass'; b.frequency.setValueAtTime(cut, t); b.frequency.exponentialRampToValueAtTime(cut * 0.35, t + d); b.Q.value = 3; o.connect(b); last = b; }
    last.connect(g).connect(bus);
    o.start(t); o.stop(t + a + d + 0.05);
  };
  const hiss = (t, { peak, d, low = 6000, type = 'highpass', bus = out }) => {
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; s.loop = true; b.type = type; b.frequency.value = low; env(g, t, 0.002, peak, d);
    s.connect(b).connect(g).connect(bus);
    s.start(t, Math.random() * 0.5); s.stop(t + d + 0.05);
  };
  const keys = (t, n, peak, d) => { tone(t, hz(n), { peak, a: 0.012, d, bus: soft }); tone(t, hz(n) * 2.001, { peak: peak * 0.28, a: 0.006, d: d * 0.45, bus: soft }); tone(t, hz(n) * 0.999, { type: 'triangle', peak: peak * 0.35, a: 0.03, d, bus: soft }); };
  let soft, music;
  const setup = (context) => {
    ctx = context;
    const all = ctx.createDynamicsCompressor(); all.threshold.value = -14; all.ratio.value = 4;
    const master = ctx.createGain(); master.gain.value = 1;
    all.connect(master).connect(ctx.destination);
    out = ctx.createGain(); out.connect(all); fx = ctx.createGain(); fx.gain.value = 1.5; fx.connect(all);
    music = ctx.createGain(); music.connect(all);
    soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 2600;
    const echo = ctx.createDelay(1), back = ctx.createGain(), wet = ctx.createGain();
    echo.delayTime.value = STEP * 3; back.gain.value = 0.34; wet.gain.value = 0.3;
    soft.connect(music); soft.connect(echo); echo.connect(back).connect(echo); echo.connect(wet).connect(music);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };
  const beat = (n, t) => {
    const s = n % 16, bar = Math.floor(n / 16), chord = CHORDS[bar % 4], part = Math.floor(bar / 4) % 4, swing = s % 2 ? STEP * 0.14 : 0;
    t += swing;
    if (part !== 0 || bar % 4 > 1) {
      if (s === 0 || s === 7 || s === 10) tone(t, 128, { to: 44, peak: 0.75, a: 0.002, d: 0.26, bus: music });
      if (s === 4 || s === 12) { hiss(t, { peak: 0.2, d: 0.14, low: 1900, type: 'bandpass', bus: music }); tone(t, 190, { to: 130, peak: 0.16, d: 0.1, bus: music }); }
      if (s % 2 === 0) hiss(t, { peak: s % 4 === 2 ? 0.075 : 0.035, d: s === 14 ? 0.16 : 0.045, low: 8200, bus: music });
    }
    for (const [at, up] of BASS) if (at === s) tone(t, hz(chord[0] - 12 + up), { type: 'sawtooth', peak: 0.17, d: 0.24, cut: 520, bus: music });
    if (s === 0 || s === 6 || (s === 11 && part > 1)) chord.slice(1).forEach((k, i) => keys(t + i * 0.012, k, s === 0 ? 0.075 : 0.05, s === 0 ? 1.1 : 0.4));
    if (part > 0) for (const [at, k] of TUNE) if (at === n % 64) tone(t, hz(k), { type: 'triangle', peak: 0.085, a: 0.006, d: 0.34, bus: soft });
  };
  const loop = () => { while (next < ctx.currentTime + 0.18) { beat(step++, next); next += STEP; } };
  return {
    get playing() { return playing; },
    get live() { return live; },
    wake() {
      if (!ctx) {
        setup(new (window.AudioContext ?? window.webkitAudioContext)());
        // One motor voice for the whole body: pitch and loudness follow how fast the joints turn.
        const a = ctx.createOscillator(), b = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), n = ctx.createBufferSource(), nf = ctx.createBiquadFilter(), ng = ctx.createGain();
        a.type = 'sawtooth'; b.type = 'triangle'; f.type = 'bandpass'; f.Q.value = 1.6; g.gain.value = 0; n.buffer = noise; n.loop = true; nf.type = 'bandpass'; nf.Q.value = 5; ng.gain.value = 0.35;
        a.connect(f); b.connect(f); n.connect(nf).connect(ng).connect(g); f.connect(g).connect(fx); a.start(); b.start(); n.start();
        hum = { a, b, f, nf, g };
      }
      ctx.resume(); live = true;
    },
    hush() { live = false; if (hum) hum.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05); },
    whirr(speed) {
      if (!live || !hum) return;
      const t = ctx.currentTime, k = Math.min(1, speed / 14), p = 105 + 330 * k;
      hum.a.frequency.setTargetAtTime(p, t, 0.05); hum.b.frequency.setTargetAtTime(p * 3.02, t, 0.05); hum.f.frequency.setTargetAtTime(p * 3.4, t, 0.05); hum.nf.frequency.setTargetAtTime(1500 + 1900 * k, t, 0.05);
      hum.g.gain.setTargetAtTime(k < 0.03 ? 0 : 0.035 + 0.1 * k, t, 0.06);
    },
    play() {
      this.wake();
      if (playing) return;
      playing = true;
      music.gain.cancelScheduledValues(ctx.currentTime); music.gain.setTargetAtTime(0.8, ctx.currentTime, 0.3);
      next = ctx.currentTime + 0.06;
      timer = setInterval(loop, 60);
    },
    stop() { if (!playing) return; playing = false; clearInterval(timer); music.gain.setTargetAtTime(0, ctx.currentTime, 0.12); },
    step(k) { if (live) { tone(ctx.currentTime, 120, { to: 52, peak: 0.42 * k, a: 0.002, d: 0.11, bus: fx }); hiss(ctx.currentTime, { peak: 0.07 * k, d: 0.04, low: 900, type: 'bandpass', bus: fx }); } },
    click() { if (live) { hiss(ctx.currentTime, { peak: 0.3, d: 0.05, low: 3200, type: 'bandpass', bus: fx }); tone(ctx.currentTime, 700, { to: 230, peak: 0.2, d: 0.08, bus: fx }); hiss(ctx.currentTime + 0.07, { peak: 0.16, d: 0.03, low: 4800, type: 'bandpass', bus: fx }); } },
    drop(k) { if (live) { tone(ctx.currentTime, 340, { to: 150, peak: 0.34 * k, d: 0.13, bus: fx }); tone(ctx.currentTime, 910, { to: 760, peak: 0.1 * k, d: 0.16, bus: fx }); hiss(ctx.currentTime, { peak: 0.2 * k, d: 0.08, low: 1500, type: 'bandpass', bus: fx }); } },
    crash() { if (live) { const t = ctx.currentTime; tone(t, 105, { to: 32, peak: 0.8, a: 0.002, d: 0.4, bus: fx }); hiss(t, { peak: 0.45, d: 0.22, low: 700, type: 'bandpass', bus: fx }); for (let i = 0; i < 4; i++) tone(t + 0.09 + i * 0.075, 420 + 190 * i, { to: 260 + 90 * i, peak: 0.15 - i * 0.03, d: 0.1, bus: fx }); } },
    fanfare(good) { if (live) (good ? [72, 76, 79, 84] : [64, 60, 55]).forEach((n, i) => tone(ctx.currentTime + i * 0.11, hz(n), { type: 'triangle', peak: 0.3, d: 0.3, bus: fx })); },
    async render(seconds) { const c = new OfflineAudioContext(2, 44100 * seconds, 44100); setup(c); for (let i = 0; i * STEP < seconds; i++) beat(i, i * STEP); return c.startRendering(); },
  };
}
