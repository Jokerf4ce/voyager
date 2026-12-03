// Voyager — music engine: a playlist of tracks (js/tracks.js), synthesised live with the Web Audio API.
// Generative tracks are composed bar by bar; recorded tracks (src: audio file) are played as-is.
// Battles raise `intensity`, which every track can use (usually: more drums and strings).

const Music = {
  ctx: null,
  enabled: true,
  volume: 0.3,
  mode: 'order',         // 'order' | 'shuffle' | 'repeat'
  trackId: null,         // the track playing (or last played)
  track: null,
  trackBar: 0,           // bar within the current track
  intensity: 0,          // 0..1, raised by battles, decays over time
  nextBarTime: 0,
  timer: null,
  audioEl: null,         // for recorded tracks
  combatMusic: true,     // v0.106: switch to a battle track (combat: true) while a fight is on, then back
  perf: 'auto',          // v0.106.1 light audio: 'auto' (on phones and tablets), 'light' or 'full'
  wasFighting: false,    // the fight state at the last bar (switches happen when it changes)
  peaceId: null,         // the track a fight interrupted
  combatTurn: 0,         // which battle track is next
  prefsKey: 'voyager_audio',

  vowels: {
    ah: [700, 1100, 2600],
    oh: [450, 800, 2830],
    oo: [325, 700, 2530],
  },

  get tracks() { return MusicTracks; },
  get beat() { return 60 / (this.track && this.track.bpm || 60); },
  get barLen() { return this.beat * 4; },

  midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); },
  // MIDI note of a scale degree of the current track (degrees beyond 7 wrap into higher octaves).
  degree(d, octave = 0) {
    const scale = this.track.scale, n = scale.length;
    const o = Math.floor(d / n), i = ((d % n) + n) % n;
    return this.track.root + 12 * (octave + o) + scale[i];
  },
  triad(d, octave) { return [this.degree(d, octave), this.degree(d + 2, octave), this.degree(d + 4, octave)]; },

  // ---- preferences ----
  loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(this.prefsKey) || '{}');
      if (typeof p.enabled === 'boolean') this.enabled = p.enabled;
      if (typeof p.volume === 'number') this.volume = p.volume;
      if (['order', 'shuffle', 'repeat'].includes(p.mode)) this.mode = p.mode;
      if (this.tracks.some((t) => t.id === p.trackId && !t.combat)) this.trackId = p.trackId;
      if (typeof p.combatMusic === 'boolean') this.combatMusic = p.combatMusic;
      if (['auto', 'light', 'full'].includes(p.perf)) this.perf = p.perf;
    } catch (e) { /* storage unavailable */ }
    if (!this.trackId) this.trackId = this.tracks[0].id;
  },
  setCombatMusic(on) { this.combatMusic = !!on; this.savePrefs(); },
  savePrefs() {
    try { localStorage.setItem(this.prefsKey, JSON.stringify({ enabled: this.enabled, volume: this.volume, mode: this.mode, trackId: this.peaceId && this.wasFighting ? this.peaceId : this.trackId, combatMusic: this.combatMusic, perf: this.perf })); } catch (e) { /* ignore */ }
  },

  // ---- audio graph ----
  build(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.gainFor(this.volume);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.02; comp.release.value = 0.4;
    const makeup = ctx.createGain(); makeup.gain.value = 1.8;
    this.out.connect(comp); comp.connect(makeup); makeup.connect(ctx.destination);
    // everything a track plays passes through `fade` (transitions between peace and battle, v0.113); `out` is the volume
    this.fade = ctx.createGain(); this.fade.connect(this.out);
    this.dry = ctx.createGain(); this.dry.gain.value = 0.55; this.dry.connect(this.fade);
    this.verb = ctx.createConvolver();
    if (this.lite) { this.verb.channelCount = 1; this.verb.channelCountMode = 'explicit'; } // light audio: one convolution, not two
    this.verb.buffer = this.impulse(ctx, this.lite ? 3 : 5.5, 2.6, this.lite ? 1 : 2);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.9;
    this.verb.connect(this.wet); this.wet.connect(this.fade);
  },

  gainFor(v) { return Math.pow(v, 1.5); },

  // A cathedral-sized reverb: stereo noise with an exponential tail.
  impulse(ctx, seconds, decay, channels = 2) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(channels, len, ctx.sampleRate);
    for (let ch = 0; ch < channels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  },

  // Route a note into the mix: `dry` of it straight, `wet` into the reverb. The pair of send gains is made once per
  // combination and shared by every note (v0.106.1: it used to be two new nodes per note).
  send(node, dry, wet) {
    this.sends = this.sends && this.sends.ctx === this.ctx ? this.sends : { ctx: this.ctx };
    const key = dry + '|' + wet;
    let s = this.sends[key];
    if (!s) {
      s = this.ctx.createGain();
      const a = this.ctx.createGain(); a.gain.value = dry; s.connect(a); a.connect(this.dry);
      const b = this.ctx.createGain(); b.gain.value = wet; s.connect(b); b.connect(this.verb);
      this.sends[key] = s;
    }
    node.connect(s);
  },

  // ---- instruments ----
  // A choir voice: detuned saws shaped by vowel formant filters, with slow vibrato.
  voice(t, midi, dur, vel, vowel = 'ah', voices = 3) {
    if (this.lite) voices = Math.min(voices, 2); // light audio: two voices per choir note
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const env = ctx.createGain();
    const att = Math.min(0.9, dur * 0.3), rel = Math.min(1.6, dur * 0.4);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + att);
    env.gain.setValueAtTime(vel, t + dur - rel);
    env.gain.linearRampToValueAtTime(0, t + dur);
    const mix = ctx.createGain(); mix.gain.value = 1 / voices;
    const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    lfo.frequency.value = 4.6 + Math.random() * 0.8;
    lfoGain.gain.setValueAtTime(0, t);
    lfoGain.gain.linearRampToValueAtTime(f0 * 0.006, t + att + 0.4);
    lfo.connect(lfoGain);
    for (let i = 0; i < voices; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f0;
      o.detune.value = (i - (voices - 1) / 2) * 7 + (Math.random() - 0.5) * 4;
      lfoGain.connect(o.frequency);
      o.connect(mix);
      o.start(t); o.stop(t + dur + 0.05);
    }
    lfo.start(t); lfo.stop(t + dur + 0.05);
    const [f1, f2, f3] = this.vowels[vowel];
    [[f1, 1, 9], [f2, 0.5, 12], [f3, 0.18, 14]].forEach(([f, g, q]) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gg = ctx.createGain(); gg.gain.value = g * 3;
      mix.connect(bp); bp.connect(gg); gg.connect(env);
    });
    this.send(env, 0.5, 0.8);
  },

  // Bowed strings: soft saws through a slowly opening low-pass filter.
  strings(t, midi, dur, vel) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + dur * 0.45);
    env.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.linearRampToValueAtTime(1400, t + dur * 0.5);
    lp.frequency.linearRampToValueAtTime(400, t + dur);
    for (const d of [-8, 8]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0; o.detune.value = d;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
    lp.connect(env);
    this.send(env, 0.6, 0.6);
  },

  // A deep drone under everything.
  drone(t, midi, dur, vel) {
    const ctx = this.ctx;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + 2.5);
    env.gain.setValueAtTime(vel, t + dur - 2.5);
    env.gain.linearRampToValueAtTime(0, t + dur);
    for (const [m, type, g] of [[midi, 'sine', 1], [midi + 12, 'triangle', 0.35], [midi + 7, 'sine', 0.25]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = this.midiHz(m);
      const gg = ctx.createGain(); gg.gain.value = g;
      o.connect(gg); gg.connect(env); o.start(t); o.stop(t + dur + 0.05);
    }
    this.send(env, 0.7, 0.4);
  },

  // A distant war drum: a falling sine thump plus a burst of low noise.
  drum(t, vel, pitch = 1) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(95 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(42 * pitch, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, vel), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g); o.start(t); o.stop(t + 1);
    const len = Math.floor(ctx.sampleRate * 0.25);
    const nb = ctx.createBuffer(1, len, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const n = ctx.createBufferSource(); n.buffer = nb;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
    const ng = ctx.createGain(); ng.gain.value = vel * 0.5;
    n.connect(lp); lp.connect(ng); ng.connect(g);
    n.start(t);
    this.send(g, 0.35, 0.9);
  },

  // A cold metallic bell: two-operator FM with a long decay.
  bell(t, midi, vel) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const car = ctx.createOscillator(), mod = ctx.createOscillator(), modGain = ctx.createGain();
    car.frequency.value = f0; mod.frequency.value = f0 * 3.5;
    modGain.gain.setValueAtTime(f0 * 2.2, t);
    modGain.gain.exponentialRampToValueAtTime(f0 * 0.05, t + 2.5);
    mod.connect(modGain); modGain.connect(car.frequency);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0005, t + 4);
    car.connect(env);
    car.start(t); mod.start(t); car.stop(t + 4.1); mod.stop(t + 4.1);
    this.send(env, 0.35, 1);
  },

  // Low brass: bright saws through a swelling filter, a little growl.
  brass(t, midi, dur, vel) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.12);
    env.gain.linearRampToValueAtTime(vel * 0.75, t + dur * 0.6);
    env.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(250, t);
    lp.frequency.linearRampToValueAtTime(1100, t + 0.25);
    lp.frequency.linearRampToValueAtTime(500, t + dur);
    for (const [d, type] of [[-5, 'sawtooth'], [5, 'sawtooth'], [0, 'square']]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f0; o.detune.value = d;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
    lp.connect(env);
    this.send(env, 0.6, 0.5);
  },

  // A shared buffer of white noise (2 s), made once per audio context.
  noiseBuffer() {
    if (this.noiseBuf && this.noiseBuf.ctx === this.ctx) return this.noiseBuf.buf;
    const len = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = { ctx: this.ctx, buf };
    return buf;
  },

  // Wind, breath or radio static: band-passed noise swelling in and out while its band sweeps from → to (Hz).
  noise(t, dur, vel, from = 300, to = 900, q = 6) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuffer(); n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(from, t);
    bp.frequency.exponentialRampToValueAtTime(to, t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + dur * 0.5);
    env.gain.linearRampToValueAtTime(0, t + dur);
    n.connect(bp); bp.connect(env);
    n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
    this.send(env, 0.4, 0.9);
  },

  // A moaning tone sliding from one pitch to another (hull groans, distant sirens). Fractional MIDI is fine.
  glide(t, from, to, dur, vel, type = 'triangle') {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(this.midiHz(from), t);
    o.frequency.exponentialRampToValueAtTime(this.midiHz(to), t + dur);
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 0.3 + Math.random() * 3; lg.gain.value = this.midiHz(from) * 0.012;
    lfo.connect(lg); lg.connect(o.frequency);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + dur * 0.35);
    env.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(lp); lp.connect(env);
    o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
    this.send(env, 0.35, 1);
  },

  // A struck metal plate: inharmonic FM with a long ring, far off in the reverb.
  metal(t, midi, vel) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(vel, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0005, t + 5);
    for (const [ratio, idx, g] of [[1.414, 2.8, 1], [2.76, 1.6, 0.5]]) {
      const car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), cg = ctx.createGain();
      car.frequency.value = f0 * (g === 1 ? 1 : 1.19); mod.frequency.value = f0 * ratio;
      mg.gain.setValueAtTime(f0 * idx, t); mg.gain.exponentialRampToValueAtTime(f0 * 0.1, t + 3);
      mod.connect(mg); mg.connect(car.frequency); cg.gain.value = g;
      car.connect(cg); cg.connect(env);
      car.start(t); mod.start(t); car.stop(t + 5.1); mod.stop(t + 5.1);
    }
    this.send(env, 0.15, 1);
  },

  // A short tick of static (Geiger counter, a dying radio).
  crackle(t, vel, freq = 3000) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuffer();
    const hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = freq; hp.Q.value = 1.5;
    const env = ctx.createGain();
    env.gain.setValueAtTime(vel, t); env.gain.exponentialRampToValueAtTime(0.0005, t + 0.03);
    n.connect(hp); hp.connect(env);
    n.start(t, Math.random() * 1.5); n.stop(t + 0.05);
    this.send(env, 0.7, 0.3);
  },

  // ---- v0.106: hard synths for the battle tracks (distortion and bit crushing, tight, little reverb) ----
  // Wave-shaper curves, made once per audio context: soft clipping (drive) and a staircase (bits = bit depth).
  curve(kind, amount) {
    const key = kind + amount;
    this.curves = this.curves && this.curves.ctx === this.ctx ? this.curves : { ctx: this.ctx };
    if (this.curves[key]) return this.curves[key];
    const n = 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i / (n - 1) * 2 - 1;
      if (kind === 'drive') c[i] = Math.tanh(x * amount) / Math.tanh(amount);
      else { const steps = Math.pow(2, amount) / 2; c[i] = Math.round(x * steps) / steps; } // 'bits'
    }
    return (this.curves[key] = c);
  },
  shaper(kind, amount) { const s = this.ctx.createWaveShaper(); s.curve = this.curve(kind, amount); s.oversample = 'none'; return s; },

  // Shared effect buses (v0.106.1): every note of a kind plays into one chain (drive → bit crush → filter → the dry and
  // reverb sends) made once per audio context, instead of building its own. That keeps the battle tracks light enough
  // for phones (about a third of the audio nodes), and notes that ring together distort together, like an amp.
  // Notes play into it at full level (so each distorts as it did with its own chain); `level` is their volume,
  // applied after the distortion. One bus per combination, so a track uses a dozen or so in all.
  bus(drive, bits, dry, wet, level = 1, lowpass = 0) {
    level = Math.round(level * 1000) / 1000;
    const key = [drive, bits, dry, wet, level, lowpass].join('|');
    this.buses = this.buses && this.buses.ctx === this.ctx ? this.buses : { ctx: this.ctx };
    if (this.buses[key]) return this.buses[key];
    const ctx = this.ctx, input = ctx.createGain();
    let node = input;
    if (drive) { const d = this.shaper('drive', drive); node.connect(d); node = d; }
    if (bits) { const b = this.shaper('bits', bits); node.connect(b); node = b; }
    if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; node.connect(f); node = f; }
    const out = ctx.createGain(); out.gain.value = level; node.connect(out);
    this.send(out, dry, wet);
    return (this.buses[key] = input);
  },
  // Light audio (v0.106.1): on phones and tablets by default (Settings → Music can force it on or off). The audio
  // runs at 24 kHz instead of 44.1–48 kHz (half the work for every sound), the reverb is mono with a shorter tail,
  // choir notes use two voices instead of three, and battle-track notes one oscillator and fewer doublings.
  get lite() {
    if (this.perf === 'light') return true;
    if (this.perf === 'full') return false;
    return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 820px), (pointer: coarse)').matches;
  },
  // Switch light audio: the audio context is rebuilt at the new sample rate (music, sound effects and voice share it).
  setPerf(mode) {
    this.perf = mode; this.savePrefs();
    const was = !!this.timer;
    if (was) { clearInterval(this.timer); this.timer = null; this.stopRecorded(); }
    if (this.ctx && this.ctx.close) { try { this.ctx.close(); } catch (e) { /* ignore */ } }
    this.ctx = null; this.buses = null; this.sends = null; this.curves = null; this.noiseBuf = null; this.hatBus = null;
    if (typeof Voice !== 'undefined') { Voice.ctx = null; Voice.buffers = {}; }
    if (was) this.start();
  },

  // A distorted, bit-crushed synth (riffs, stabs, leads). o: { waves, detune, drive, bits, from, to, q, att, rel, dry, wet, glide }
  // Per note: its oscillators, a sweeping filter and an envelope, into the shared bus for its drive and bit depth.
  crush(t, midi, dur, vel, o = {}) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const all = o.waves || ['sawtooth', 'square'], waves = this.lite ? all.slice(0, 1) : all, peak = 1 / waves.length;
    const env = ctx.createGain(), att = o.att ?? 0.004, rel = Math.min(o.rel ?? 0.05, dur * 0.5);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + att);
    env.gain.setValueAtTime(peak, t + Math.max(att, dur - rel));
    env.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = o.q ?? 4;
    lp.frequency.setValueAtTime(o.from ?? 2400, t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(60, o.to ?? 500), t + Math.max(0.03, dur));
    waves.forEach((type, k) => {
      const osc = ctx.createOscillator(); osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      if (o.glide) osc.frequency.exponentialRampToValueAtTime(this.midiHz(midi + o.glide), t + dur);
      osc.detune.value = (k - (waves.length - 1) / 2) * (o.detune ?? 12);
      osc.connect(lp); osc.start(t); osc.stop(t + dur + 0.05);
    });
    lp.connect(env);
    env.connect(this.bus(o.drive ?? 6, o.bits ?? 5, o.dry ?? 0.8, o.wet ?? 0.12, vel));
  },
  // A punchy, driven kick.
  kick(t, vel) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain(); g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.002, t + 0.32);
    o.connect(g); o.start(t); o.stop(t + 0.35);
    g.connect(this.bus(1.4, 0, 0.9, 0.05, vel)); // a light drive: it now acts on the fading hit, so more would stretch it
  },
  // A crushed snare: a short tone and a burst of noise through a staircase.
  snare(t, vel, bits = 4) {
    const ctx = this.ctx, g = ctx.createGain();
    g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.002, t + 0.22);
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuffer();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8;
    const tone = ctx.createOscillator(); tone.type = 'triangle'; tone.frequency.setValueAtTime(220, t); tone.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    const tg = ctx.createGain(); tg.gain.value = 0.6;
    n.connect(bp); bp.connect(g); tone.connect(tg); tg.connect(g);
    n.start(t, Math.random() * 1.5); n.stop(t + 0.25); tone.start(t); tone.stop(t + 0.12);
    g.connect(this.bus(0, bits, 0.8, 0.2, vel / 0.7));
  },
  // A closed hi-hat tick (open = longer).
  hat(t, vel, open = false) {
    const ctx = this.ctx, n = ctx.createBufferSource(); n.buffer = this.noiseBuffer();
    const g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.001, t + (open ? 0.25 : 0.045));
    n.connect(g); n.start(t, Math.random() * 1.5); n.stop(t + 0.3);
    if (!this.hatBus || this.hatBus.context !== ctx) { const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; this.send(hp, 0.6, 0.1); this.hatBus = hp; }
    g.connect(this.hatBus);
  },
  // A sub bass under the riffs (lightly driven so it is heard on small speakers).
  sub(t, midi, dur, vel) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = this.midiHz(midi);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.01);
    g.gain.setValueAtTime(1, t + Math.max(0.01, dur - 0.04)); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.05);
    g.connect(this.bus(2.2, 0, 0.9, 0.02, vel));
  },
  // A low square beep, like a machine's warning (slightly crushed).
  beep(t, midi, dur, vel, bits = 6) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = this.midiHz(midi);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.003);
    g.gain.setValueAtTime(1, t + Math.max(0.004, dur - 0.01)); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.02);
    g.connect(this.bus(0, bits, 0.7, 0.35, vel, 1400));
  },
  // An industrial clank: a metal strike that is cut short (a hammer on a pipe), plus a click of noise.
  clank(t, midi, vel) {
    const ctx = this.ctx, f0 = this.midiHz(midi);
    const env = ctx.createGain(); env.gain.setValueAtTime(vel, t); env.gain.exponentialRampToValueAtTime(0.0008, t + 0.35);
    for (const [ratio, idx] of (this.lite ? [[1.414, 3]] : [[1.414, 3], [3.17, 1.5]])) {
      const car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain();
      car.frequency.value = f0; mod.frequency.value = f0 * ratio; mg.gain.setValueAtTime(f0 * idx, t); mg.gain.exponentialRampToValueAtTime(f0 * 0.2, t + 0.3);
      mod.connect(mg); mg.connect(car.frequency); car.connect(env); car.start(t); mod.start(t); car.stop(t + 0.4); mod.stop(t + 0.4);
    }
    this.send(env, 0.6, 0.45);
  },

  // ---- playlist ----
  find(id) { return this.tracks.find((t) => t.id === id) || this.tracks[0]; },

  // Is a fight on (a battle being set up or fought)? The labs' simulated battles don't count.
  fighting() {
    if ((typeof Bot !== 'undefined' && Bot.running) || (typeof CombatLab !== 'undefined' && CombatLab.running)) return this.wasFighting;
    return typeof G !== 'undefined' && !!G && !!G.battle && G.battle.phase !== 'over';
  },
  // The next track: battle tracks while fighting (in turn), the others otherwise; within those, by the play mode.
  nextTrackId() {
    const fight = this.combatMusic && this.wasFighting;
    const pool = this.tracks.filter((t) => !!t.combat === fight);
    const list = pool.length ? pool : this.tracks, i = list.findIndex((t) => t.id === this.trackId);
    if (fight) return list[(this.combatTurn++) % list.length].id;
    if (i < 0) return (this.peaceId && list.some((t) => t.id === this.peaceId) ? this.peaceId : list[0].id); // back from a battle track
    if (this.mode === 'repeat') return this.trackId;
    if (this.mode === 'shuffle' && list.length > 1) {
      let j; do { j = Math.floor(Math.random() * list.length); } while (j === i);
      return list[j].id;
    }
    return list[(i + 1) % list.length].id;
  },

  // Switch to a track. Generative notes already scheduled ring out under the new track.
  load(id) {
    this.stopRecorded();
    this.trackId = id;
    this.track = this.find(id);
    this.trackBar = 0;
    this.savePrefs();
    if (this.track.src) this.playRecorded(this.track);
    if (typeof UI !== 'undefined' && G) UI.renderTop();
  },

  // Play a specific track now (from the Settings list).
  play(id) {
    if (!this.timer) { this.enabled = true; this.trackId = id; this.start(); return; }
    this.load(id);
    this.nextBarTime = this.ctx.currentTime + 0.3; // start now; the old track's last notes ring out underneath
    this.tick();
  },

  skip() { if (this.timer) this.play(this.nextTrackId()); },

  setMode(m) { this.mode = m; this.savePrefs(); },

  playRecorded(track) {
    try {
      const a = new Audio(track.src);
      a.onended = () => { if (this.audioEl === a && this.timer) { this.load(this.nextTrackId()); this.nextBarTime = this.ctx.currentTime + 0.3; } };
      const src = this.ctx.createMediaElementSource(a);
      src.connect(this.fade);
      this.audioEl = a;
      a.play().catch(() => {});
    } catch (e) { this.audioEl = null; }
  },
  stopRecorded() { if (this.audioEl) { this.audioEl.onended = null; this.audioEl.pause(); this.audioEl = null; } },

  // When a fight starts, the music switches to a battle track; when it is over, back to the track it interrupted.
  // v0.113: not a cut but a transition: what is already scheduled dips away, the new track starts on the next bar and
  // swells in (fast into a battle, with an impact on its first beat; slowly back to peace).
  checkFight() {
    const now = this.fighting();
    if (now === this.wasFighting) return;
    this.wasFighting = now;
    if (!this.combatMusic) return;
    let id = null;
    if (now) { if (!this.track || !this.track.combat) this.peaceId = this.trackId; id = this.nextTrackId(); }
    else if (this.track && this.track.combat) id = this.peaceId && this.tracks.some((t) => t.id === this.peaceId) ? this.peaceId : this.nextTrackId();
    if (!id) return;
    this.transition(now);
    this.load(id);
    if (now) this.stinger(this.nextBarTime);
  },
  // Dip the music that is already scheduled, then bring it back from the next bar (nextBarTime, at least 0.6 s away).
  transition(toBattle) {
    const ctx = this.ctx, g = this.fade && this.fade.gain;
    if (!ctx || !g) return;
    const t0 = ctx.currentTime;
    this.nextBarTime = Math.max(this.nextBarTime, t0 + 0.6);
    const at = this.nextBarTime, rise = toBattle ? 1.2 : 4;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(g.value, t0);
    g.linearRampToValueAtTime(0.06, at - 0.05);
    g.linearRampToValueAtTime(toBattle ? 0.8 : 0.5, at + 0.15);
    g.linearRampToValueAtTime(1, at + rise);
  },
  // A battle's first beat: a low boom, a falling noise sweep and a brass stab on the new track's root.
  stinger(t) {
    const root = this.track && this.track.root ? this.track.root + 12 : 36;
    this.kick(t, 0.9);
    this.drum(t, 0.7, 0.6);
    this.noise(t, 1.6, 0.05, 2400, 200, 3);
    this.brass(t, root, 0.9, 0.09);
    if (!this.lite) this.brass(t, root + 7, 0.9, 0.06);
  },
  // How hot the fight is (0.35 … 1): it climbs as either side's hull runs out, so the music swells towards the end.
  fightHeat() {
    const b = typeof G !== 'undefined' && G && G.battle;
    if (!b || b.phase !== 'fight' || !b.units) return 0;
    const share = (side) => { const us = b.units.filter((u) => u.side === side), max = us.reduce((a, u) => a + (u.hullMax || u.hull || 0), 0);
      return max ? us.reduce((a, u) => a + (u.dead ? 0 : Math.max(0, u.hull)), 0) / max : 1; };
    return Math.min(1, 0.35 + 0.65 * (1 - Math.min(share('player'), share('enemy'))));
  },

  tick() {
    if (!this.track || this.track.src) return; // recorded tracks run on their own
    while (this.nextBarTime < this.ctx.currentTime + 1.5) {
      this.checkFight();
      if (this.trackBar >= this.track.bars) {
        this.load(this.nextTrackId());
        this.nextBarTime += this.beat; // a breath between tracks
        if (this.track.src) return;
      }
      if (this.wasFighting) this.intensity = Math.max(this.intensity, this.fightHeat()); // the fight keeps it up
      this.track.bar(this, this.nextBarTime, this.trackBar);
      this.trackBar++;
      this.intensity *= 0.85;
      this.nextBarTime += this.barLen;
    }
  },

  // A new audio context with large buffers ('playback'): music needs no instant reaction, and on phones the
  // larger buffers stop the crackle you get when the audio thread falls behind. Old browsers that don't take
  // options get the default.
  newContext(AC) {
    const opts = this.lite ? { latencyHint: 'playback', sampleRate: 24000 } : { latencyHint: 'playback' };
    try { return new AC(opts); } catch (e) { try { return new AC({ latencyHint: 'playback' }); } catch (e2) { return new AC(); } }
  },

  // ---- playback ----
  // Browsers only allow audio after a user gesture, so this is called from the first click.
  start() {
    if (!this.enabled || this.timer) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!this.ctx || !(this.ctx instanceof AC)) this.build(this.newContext(AC));
      this.ctx.resume();
    } catch (e) { return; }
    this.out.gain.cancelScheduledValues(this.ctx.currentTime);
    this.out.gain.setValueAtTime(0, this.ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(this.gainFor(this.volume), this.ctx.currentTime + 3);
    this.nextBarTime = this.ctx.currentTime + 0.2;
    this.timer = setInterval(() => this.tick(), 250);
    this.load(this.trackId || this.tracks[0].id);
    this.tick();
  },

  stop() {
    clearInterval(this.timer); this.timer = null;
    this.stopRecorded();
    if (this.ctx && this.ctx.state === 'running') {
      const now = this.ctx.currentTime;
      this.out.gain.cancelScheduledValues(now);
      this.out.gain.setValueAtTime(this.out.gain.value, now);
      this.out.gain.linearRampToValueAtTime(0, now + 1.5);
      setTimeout(() => { if (!this.timer && this.ctx) this.ctx.suspend(); }, 1600);
    }
  },

  toggle() {
    this.enabled = !this.enabled;
    this.savePrefs();
    this.enabled ? this.start() : this.stop();
  },

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    this.savePrefs();
    if (this.ctx && this.timer) this.out.gain.setTargetAtTime(this.gainFor(this.volume), this.ctx.currentTime, 0.2);
  },

  // Battles push the music towards drums and strings.
  battle(strength = 0.7) { this.intensity = Math.min(1, this.intensity + strength); },

  // Render part of a generative track offline (for testing or exporting a sample).
  async render(seconds = 30, trackId = this.tracks[0].id, sampleRate = 44100) {
    const off = new OfflineAudioContext(2, Math.floor(seconds * sampleRate), sampleRate);
    const keep = { ctx: this.ctx, out: this.out, fade: this.fade, dry: this.dry, verb: this.verb, wet: this.wet, track: this.track, trackBar: this.trackBar };
    this.build(off);
    this.track = this.find(trackId);
    let i = 0;
    for (let t = 0.1; t < seconds; t += this.barLen) this.track.bar(this, t, i++);
    const buf = await off.startRendering();
    Object.assign(this, keep);
    return buf;
  },
};
