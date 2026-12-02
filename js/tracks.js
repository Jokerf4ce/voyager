// Voyager — soundtrack tracks. Each track is a little composition played by the Music engine (js/music.js).
//
// Generative track: { id, name, mood, root (MIDI), scale, bpm, bars, bar(M, t, i) }
//   bar() is called once per bar with the engine M, the start time t and the bar number i within the track,
//   and schedules notes with M's instruments: M.voice, M.strings, M.drone, M.drum, M.bell, M.brass,
//   and for the dark tracks M.noise (wind/static), M.glide (sliding moans), M.metal (struck metal), M.crackle (static ticks),
//   and for the battle tracks (v0.106) M.crush (distorted, bit-crushed synth), M.kick, M.snare, M.hat, M.sub, M.beep, M.clank.
// combat: true marks a battle track: played while a fight is on (Music.checkFight), not in the normal rotation.
//   Use M.degree(d, octave) / M.triad(d, octave) for notes in the track's scale; M.intensity is 0..1 (battles).
// Recorded track: { id, name, mood, src: 'assets/music/file.mp3' } plays an audio file instead.

const MusicTracks = [
  // ---------------------------------------------------------------------------
  {
    id: 'cathedral',
    name: 'Cathedral of Ash',
    mood: 'Monk choir over a drone; strings and war drums rise and fall.',
    root: 38,                          // D2
    scale: [0, 2, 3, 5, 7, 8, 10],     // D natural minor
    bpm: 54,
    bars: 7 * 4 * 2,                   // the whole form twice
    // Chord roots as scale degrees: i VI VII v / i iv VI VII / i VII VI v
    progressions: [[0, 5, 6, 4], [0, 3, 5, 6], [0, 6, 5, 4]],
    form: ['chant', 'chant', 'choir', 'rise', 'rise', 'choir', 'hush'],

    // A plainchant-like phrase over 4 bars: stepwise random walk, long final note on a chord tone.
    chant(M, t, prog) {
      let deg = 7 + [0, 2, 4][Math.floor(Math.random() * 3)];
      let beat = 0;
      const total = 16;
      while (beat < total - 4) {
        const len = Math.random() < 0.65 ? 1 : 2;
        const vowel = Math.random() < 0.7 ? 'ah' : 'oh';
        M.voice(t + beat * M.beat, M.degree(deg, 1), len * M.beat * 1.05, 0.22, vowel, 2);
        beat += len;
        const r = Math.random();
        deg += r < 0.4 ? -1 : r < 0.75 ? 1 : r < 0.87 ? -2 : 2;
        deg = Math.max(5, Math.min(12, deg));
      }
      const last = prog[3];
      const target = 7 + (Math.random() < 0.5 ? last : last + 4) % 7;
      M.voice(t + beat * M.beat, M.degree(target, 1), (total - beat) * M.beat, 0.24, 'oh', 2);
    },

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const section = this.form[phrase % this.form.length];
      const prog = this.progressions[Math.floor(phrase / this.form.length) % this.progressions.length];
      const chord = prog[inPhrase];
      const hot = M.intensity;

      if (inPhrase === 0) M.drone(t, this.root, M.barLen * 4, section === 'hush' ? 0.16 : 0.22);

      if (section !== 'hush') {
        const [a, b, c] = M.triad(chord, 1);
        const vel = section === 'chant' ? 0.07 : 0.11;
        for (const m of [a - 12, a, b, c]) M.voice(t, m, M.barLen * 1.02, vel, section === 'chant' ? 'oo' : 'ah');
      }

      if (section === 'chant' && inPhrase === 0) this.chant(M, t, prog);
      if (section === 'rise' && inPhrase === 0 && Math.random() < 0.7) this.chant(M, t, prog);

      if (section === 'choir' || section === 'rise' || hot > 0.3) {
        const [a, , c] = M.triad(chord, 0);
        M.strings(t, a, M.barLen, 0.05 + 0.05 * hot);
        M.strings(t, c, M.barLen, 0.035 + 0.04 * hot);
      }

      const drums = section === 'rise' ? 0.6 + 0.4 * hot : hot;
      if (drums > 0.15) {
        M.drum(t, 0.5 * drums, 1);
        M.drum(t + M.beat * 2, 0.35 * drums, 1.15);
        if (drums > 0.5) M.drum(t + M.beat * 2.5, 0.25 * drums, 1.3);
        if (inPhrase === 3 && drums > 0.4) {
          for (let k = 0; k < 6; k++) M.drum(t + M.beat * (3 + k / 6), (0.15 + k * 0.05) * drums, 1.2);
        }
      }
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'drift',
    name: 'Cold Drift',
    mood: 'Exploring the dark: slow pads, distant bells, a faint choir.',
    root: 40,                          // E2
    scale: [0, 2, 3, 5, 7, 9, 10],     // E Dorian: minor, with a glimmer of hope in the raised 6th
    bpm: 46,
    bars: 48,
    progressions: [[0, 3, 0, 6], [0, 5, 3, 4], [0, 6, 5, 3]],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const prog = this.progressions[phrase % this.progressions.length];
      const chord = prog[inPhrase];
      const hot = M.intensity;

      if (inPhrase === 0) M.drone(t, this.root, M.barLen * 4, 0.18);

      // wide, soft pad: open fifths in strings plus a hushed 'oo' choir
      const [a, b, c] = M.triad(chord, 1);
      M.strings(t, a - 12, M.barLen * 1.05, 0.04);
      M.strings(t, c - 12, M.barLen * 1.05, 0.03);
      if (phrase % 3 !== 2) for (const m of [a, b]) M.voice(t, m, M.barLen * 1.05, 0.05, 'oo');

      // bells: a few notes per bar, drifting high over the chord
      let beat = Math.random() < 0.5 ? 0 : 1;
      while (beat < 4) {
        if (Math.random() < 0.55) {
          const d = chord + [0, 2, 4, 7, 9][Math.floor(Math.random() * 5)];
          M.bell(t + beat * M.beat + Math.random() * 0.05, M.degree(d, 3), 0.09 + Math.random() * 0.05);
        }
        beat += Math.random() < 0.5 ? 1 : 1.5;
      }

      // battles still bring a heartbeat of drums
      if (hot > 0.2) {
        M.drum(t, 0.45 * hot, 0.9);
        M.drum(t + M.beat * 2.5, 0.3 * hot, 1);
      }
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'tide',
    name: 'Iron Tide',
    mood: 'War: a driving drum ostinato, low brass and a choir crying out.',
    root: 36,                          // C2
    scale: [0, 2, 3, 5, 7, 8, 11],     // C harmonic minor: the raised 7th sounds menacing
    bpm: 72,
    bars: 48,
    progressions: [[0, 5, 3, 4], [0, 0, 5, 4], [0, 3, 5, 4]],
    form: ['build', 'war', 'war', 'choir', 'war', 'fall'],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const section = this.form[phrase % this.form.length];
      const prog = this.progressions[phrase % this.progressions.length];
      const chord = prog[inPhrase];
      const hot = M.intensity;
      const loud = section === 'war' || section === 'choir' ? 1 : section === 'build' ? 0.4 + inPhrase * 0.15 : 0.5;

      if (inPhrase === 0) M.drone(t, this.root, M.barLen * 4, 0.2);

      // drum ostinato: BOOM . boom boom | BOOM . boom . (with fills at the end of each phrase)
      const dv = Math.min(1, loud * 0.85 + hot * 0.3);
      if (section !== 'fall' || inPhrase < 2) {
        M.drum(t, 0.55 * dv, 0.9);
        M.drum(t + M.beat * 1.5, 0.3 * dv, 1.2);
        M.drum(t + M.beat * 2, 0.45 * dv, 1);
        if (inPhrase % 2 === 0) M.drum(t + M.beat * 3, 0.3 * dv, 1.2);
        if (inPhrase === 3 && section !== 'fall') for (let k = 0; k < 8; k++) M.drum(t + M.beat * (3 + k / 8), (0.12 + k * 0.05) * dv, 1.3);
      }

      // strings: pulsing eighth notes on the chord root
      const [a, b, c] = M.triad(chord, 0);
      for (let k = 0; k < 8; k++) M.strings(t + k * M.beat / 2, a + 12, M.beat * 0.45, (0.025 + 0.02 * loud) * (k % 2 ? 0.7 : 1));

      // low brass on the chord, swelling each bar
      if (section !== 'build' || inPhrase >= 2) {
        M.brass(t, a, M.barLen * 0.95, 0.06 * loud);
        M.brass(t, c, M.barLen * 0.95, 0.045 * loud);
      }

      // choir crying out on long chord tones
      if (section === 'choir' || (section === 'war' && inPhrase === 2)) {
        for (const m of [a + 12, b + 12, c + 12]) M.voice(t, m, M.barLen * 1.02, 0.09, 'ah');
        if (inPhrase === 0) M.voice(t, M.degree(chord + 7, 2), M.barLen * 2, 0.16, 'ah', 2);
      }
    },
  },
  // ---------------------------------------------------------------------------
  {
    id: 'hollow',
    name: 'The Hollow Choir',
    mood: 'Dread: a drone that grinds against itself, a choir in semitones, wind through empty decks.',
    root: 35,                          // B1
    scale: [0, 1, 3, 5, 6, 8, 10],     // B Locrian: no stable fifth anywhere
    bpm: 40,
    bars: 40,
    form: ['void', 'choir', 'choir', 'void', 'wail'],
    chords: [0, 4, 1, 3],              // scale degrees the choir clusters on

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const section = this.form[phrase % this.form.length];
      const hot = M.intensity;

      // The drone has a perfect fifth, the scale a diminished one: they grind. A ghost a semitone up beats against it.
      if (inPhrase === 0) {
        M.drone(t, this.root, M.barLen * 4, 0.17);
        M.drone(t + M.beat, this.root + 1, M.barLen * 4 - M.beat, 0.045);
      }

      // wind through the decks, rising or falling
      if (i % 2 === 0) {
        const up = Math.random() < 0.5;
        M.noise(t + Math.random() * M.beat, M.barLen * 2, section === 'void' ? 0.06 : 0.04, up ? 180 : 700, up ? 700 : 180, 5);
      }

      // choir: two voices a semitone apart, barely there
      if (section === 'choir' || section === 'wail') {
        const d = this.chords[inPhrase];
        const a = M.degree(d, 2);
        M.voice(t, a, M.barLen * 1.1, 0.055, 'oo', 2);
        M.voice(t + M.beat * 0.5, a + 1, M.barLen * 1.05 - M.beat * 0.5, 0.04, 'oo', 2);
        if (inPhrase === 2) M.voice(t, M.degree(d + 4, 1), M.barLen * 2, 0.05, 'oh', 2);
      }

      // a lone wail sliding down a semitone, high and far away
      if (section === 'wail' && inPhrase % 2 === 0) {
        const top = M.degree(4 + Math.floor(Math.random() * 3), 4);
        M.glide(t + Math.random() * M.beat, top, top - 1.2, M.barLen * 1.8, 0.035, 'sine');
      }

      // something heavy, somewhere in the ship
      if (Math.random() < (section === 'void' ? 0.3 : 0.15)) M.metal(t + M.beat * Math.floor(Math.random() * 4), this.root + 24 + Math.floor(Math.random() * 6), 0.06);

      // in battle: a slow heartbeat
      if (hot > 0.2) {
        M.drum(t, 0.4 * hot, 0.6);
        M.drum(t + M.beat * 0.4, 0.25 * hot, 0.55);
      }
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'signal',
    name: 'Signal from Below',
    mood: 'A dead channel crackling, a music-box motif slightly out of tune, a heartbeat that skips.',
    root: 29,                          // F1
    scale: [0, 1, 3, 5, 7, 8, 10],     // F Phrygian: the flat second hangs over everything
    bpm: 58,
    bars: 48,
    form: ['static', 'motif', 'motif', 'static', 'motif', 'swell'],
    motif: [7, 8, 7, 4],               // scale degrees, a minor-second turn falling to the fifth

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const section = this.form[phrase % this.form.length];
      const hot = M.intensity;

      if (inPhrase === 0) M.drone(t, this.root, M.barLen * 4, 0.16);

      // Geiger crackle: a few ticks, sometimes a burst
      const ticks = (section === 'static' ? 6 : 3) + Math.floor(Math.random() * 4) + (Math.random() < 0.15 ? 10 : 0);
      for (let k = 0; k < ticks; k++) M.crackle(t + Math.random() * M.barLen, 0.025 + Math.random() * 0.05, 1800 + Math.random() * 3500);

      // a radio dial sweeping through nothing
      if (Math.random() < (section === 'static' ? 0.7 : 0.35)) {
        const up = Math.random() < 0.5;
        M.noise(t + Math.random() * M.beat, M.barLen * (0.8 + Math.random()), 0.035, up ? 400 : 2600, up ? 2600 : 400, 18);
      }

      // the motif, played a third of a semitone sharp; now and then a note goes missing or drops a tritone
      if ((section === 'motif' || section === 'swell') && i % 2 === 0) {
        this.motif.forEach((d, k) => {
          const r = Math.random();
          if (k > 0 && r < 0.12) return;
          const m = M.degree(d, 3) + 0.33 - (k === 3 && r > 0.85 ? 6 : 0);
          M.bell(t + k * M.beat * 0.75, m, 0.07);
        });
      }

      // strings a tritone apart, swelling every two bars
      if (i % 2 === 0 && section !== 'static') {
        M.strings(t, this.root + 12, M.barLen * 2, 0.04);
        M.strings(t + M.beat, this.root + 18, M.barLen * 2 - M.beat, 0.03);
      }
      if (section === 'swell') M.voice(t, M.degree(1, 2), M.barLen * 1.05, 0.05 + inPhrase * 0.02, 'ah', 2);

      // a heartbeat that does not keep time
      const beatVel = 0.22 + 0.4 * hot;
      for (const b of [0, 2]) {
        if (b === 2 && Math.random() < 0.25) continue; // skipped beat
        const at = t + M.beat * b + (Math.random() - 0.5) * 0.12;
        M.drum(at, beatVel, 0.55);
        M.drum(at + 0.24, beatVel * 0.6, 0.5);
      }
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'hull',
    name: 'Groaning Hull',
    mood: 'The ship under strain: metal groans, brass in grinding seconds, a thin whistle that will not stop.',
    root: 37,                          // C#2
    scale: [0, 1, 4, 5, 7, 8, 10],     // C# Phrygian dominant: old, ritual, wrong
    bpm: 50,
    bars: 48,
    form: ['creak', 'creak', 'dread', 'dread', 'creak', 'collapse'],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), inPhrase = i % 4;
      const section = this.form[phrase % this.form.length];
      const hot = M.intensity;

      if (inPhrase === 0) M.drone(t, this.root, M.barLen * 4, section === 'collapse' ? 0.22 : 0.17);

      // the hull groans: low saws bending down
      if (i % 2 === 0 || section === 'collapse') {
        const from = this.root + 12 + Math.floor(Math.random() * 5);
        M.glide(t + Math.random() * M.beat, from, from - 2 - Math.random() * 3, M.barLen * 1.6, section === 'creak' ? 0.05 : 0.035, 'sawtooth');
      }

      // metal stress: hits at odd moments
      const hits = section === 'creak' ? 1 + Math.floor(Math.random() * 2) : Math.random() < 0.4 ? 1 : 0;
      for (let k = 0; k < hits; k++) M.metal(t + Math.random() * M.barLen, this.root + 19 + Math.floor(Math.random() * 10), 0.05 + Math.random() * 0.03);

      // brass grinding in minor seconds
      if (section === 'dread' || section === 'collapse') {
        const base = section === 'collapse' ? this.root + 12 - inPhrase : M.degree([0, 1, 0, 4][inPhrase], 1);
        M.brass(t, base, M.barLen * 0.98, 0.045);
        M.brass(t + M.beat * 0.5, base + 1, M.barLen * 0.98 - M.beat * 0.5, 0.035);
        if (inPhrase === 2) M.voice(t, base + 13, M.barLen * 2, 0.07, 'ah', 3);
      }

      // the whistle: a thin sine wavering a fraction of a semitone, always slightly sharp
      if (inPhrase === 0 && section !== 'collapse') {
        const m = M.degree(4, 4);
        M.glide(t, m + 0.15, m + 0.55, M.barLen * 4, 0.02, 'sine');
      }

      // the collapse: wind rising under everything
      if (section === 'collapse' && inPhrase === 0) M.noise(t, M.barLen * 4, 0.08, 150, 1500, 3);

      // a distant war drum, slow and uneven
      const dv = (section === 'dread' ? 0.35 : section === 'collapse' ? 0.5 : 0.18) + hot * 0.4;
      if (i % 2 === 0 || section !== 'creak') M.drum(t, 0.5 * dv, 0.7);
      if (section !== 'creak' && Math.random() < 0.6) M.drum(t + M.beat * (2 + (Math.random() < 0.5 ? 0.33 : 0)), 0.35 * dv, 0.75);
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'liturgy',
    name: 'Dead Star Liturgy',
    mood: 'A funeral for a sun: low brass chorales in open fifths, a deep bell tolling, a choir answering from far off.',
    root: 31,                          // G1
    scale: [0, 2, 3, 5, 7, 8, 10],     // G Aeolian
    bpm: 52,
    bars: 48,
    form: ['toll', 'chorale', 'chorale', 'toll', 'answer', 'requiem'],
    // the chorale: two chords a bar, as scale degrees of the bass (the brass plays root and fifth over it)
    chorale: [[0, 5], [3, 4], [0, 2], [5, 4]],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const hot = M.intensity;

      if (k === 0) M.drone(t, this.root, M.barLen * 4, section === 'toll' ? 0.2 : 0.14);
      // wind across a dead hull, now and then
      if (Math.random() < 0.4) M.noise(t + Math.random() * M.beat, M.barLen * 1.3, 0.025, 200, 700, 4);

      // the bell: once every bar while tolling, every other bar otherwise, a fifth below on the last of a phrase
      if (section === 'toll' || i % 2 === 0) M.bell(t, M.degree(k === 3 ? -3 : 0, 3), 0.09);

      // the brass chorale in open fifths
      if (section !== 'toll') {
        this.chorale[k].forEach((d, h) => {
          const at = t + h * M.beat * 2, len = M.beat * 2 * 0.98;
          M.brass(at, M.degree(d, 1), len, 0.065 + 0.03 * hot);
          M.brass(at, M.degree(d + 4, 1), len, 0.045 + 0.02 * hot);
          M.strings(at, M.degree(d, 2), len, 0.035);
        });
      }
      // the choir answers each chord from far off, a beat late
      if (section === 'answer' || section === 'requiem') {
        this.chorale[k].forEach((d, h) => M.voice(t + h * M.beat * 2 + M.beat, M.degree(d + 2, 3), M.beat * 1.8, 0.045, h ? 'oh' : 'ah', 3));
      }
      // timpani at phrase ends, louder as the war comes closer
      if (k === 3) for (let r = 0; r < 4; r++) M.drum(t + M.beat * (2 + r * 0.5), 0.18 + 0.08 * r + 0.3 * hot, 0.7);
      if (section === 'requiem' && k === 0) M.drum(t, 0.5 + 0.3 * hot, 0.5);
    },
  },

  // ---------------------------------------------------------------------------
  {
    id: 'watch',
    name: 'The Long Watch',
    mood: 'Night shift on a dying ship: a slow arpeggio on cold strings, a lullaby on a broken music box, metal settling.',
    root: 33,                          // A1
    scale: [0, 2, 3, 5, 7, 8, 10],     // A Aeolian
    bpm: 64,
    bars: 48,
    form: ['still', 'lullaby', 'lullaby', 'still', 'lullaby', 'fade'],
    progression: [0, 5, 3, 4],         // i – VI – iv – v, one chord a bar
    // the lullaby, in eighth notes (scale degrees above the octave; null = rest)
    tune: [[4, null, 3, 2, 3, null, null, null], [2, null, 0, 1, 2, null, null, null], [3, null, 2, 1, 2, null, 0, null], [1, null, null, null, -1, null, null, null]],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const hot = M.intensity, chord = this.progression[k];

      if (k === 0) M.drone(t, this.root, M.barLen * 4, 0.3);
      // a slow arpeggio of the chord on cold strings (root, third, fifth, octave)
      [0, 2, 4, 7].forEach((d, n) => M.strings(t + n * M.beat, M.degree(chord + d, 2), M.beat * 1.9, section === 'still' ? 0.1 : 0.12));

      // the music box: the lullaby, every note a touch flat, now and then one missing
      if (section !== 'still') {
        this.tune[k].forEach((d, e) => {
          if (d == null || (section === 'fade' && Math.random() < 0.3)) return;
          M.bell(t + e * M.beat / 2, M.degree(d + 7, 3) - 0.18, 0.11);
        });
      }
      // the hull settling: a creak (a slow glide) or a far-off knock of metal
      if (Math.random() < 0.35) M.glide(t + Math.random() * M.barLen * 0.6, 50 + Math.random() * 6, 47 + Math.random() * 4, M.barLen * 0.7, 0.03, 'sawtooth');
      if (Math.random() < 0.25) M.metal(t + Math.random() * M.barLen, 62 + Math.floor(Math.random() * 6), 0.04);
      // a soft heartbeat once raids are near
      if (hot > 0.2) { M.drum(t, 0.12 + 0.3 * hot, 0.55); M.drum(t + 0.26, 0.08 + 0.2 * hot, 0.5); }
      if (section === 'fade' && k === 3) M.voice(t, M.degree(0, 3), M.barLen, 0.04, 'oh', 2);
    },
  },
  // ---------------------------------------------------------------------------
  // Battle tracks (v0.106): combat: true. They play while a fight is on (Music.checkFight) and are left out of the
  // normal rotation. Distorted, bit-crushed synths (M.crush), driven drums (M.kick, M.snare, M.hat), sub bass (M.sub).
  {
    id: 'plasma',
    name: 'Plasma Burns',
    combat: true,
    mood: 'Battle: chugging bit-crushed riffs, double-kick drums, a dissonant lead screaming over the fire.',
    root: 28,                              // E1
    scale: [0, 1, 3, 5, 7, 8, 10],         // E Phrygian: the flat second is the menace
    bpm: 150,
    bars: 64,
    form: ['intro', 'riff', 'riff', 'grind', 'lead', 'riff', 'break', 'lead'],
    // 16th-note riffs: semitones above E2 (null = rest). Low chugs on the root, accents on the flat 2nd, minor 3rd and tritone.
    riffs: [
      [0, 0, null, 0, 0, null, 0, 0, null, 0, 0, null, 1, null, 0, null],
      [0, 0, null, 0, 0, null, 0, 0, 3, null, 3, null, 1, 1, null, null],
      [0, 0, null, 0, 0, null, 0, 0, null, 0, 0, null, 6, null, 5, null],
      [0, null, 0, 0, null, 0, 0, null, 8, null, 7, null, 6, null, 1, null],
    ],
    // the breakdown's chords: [semitones, beats]
    grind: [[[0, 2], [1, 2]], [[0, 2], [6, 2]], [[0, 2], [1, 2]], [[8, 2], [7, 1], [6, 1]]],
    // the lead: eighth notes, semitones above E4 (null = hold or rest)
    lead: [
      [7, null, 8, 7, 5, null, 3, 1],
      [0, null, null, 1, 3, null, 1, null],
      [7, null, 8, 10, 12, null, 10, 8],
      [7, null, 6, null, 1, null, 0, null],
    ],

    chug(M, t, n, accent, vel) {
      const s = M.beat / 4;
      M.crush(t, 40 + n, accent ? s * 1.8 : s * 0.85, vel * (accent ? 1.1 : 1), { drive: 9, bits: 5, from: accent ? 2600 : 1500, to: 380, q: 5 });
      if (!M.lite && (n === 0 || n === 1)) M.crush(t, 47 + n, s * 0.85, vel * 0.55, { drive: 9, bits: 5, from: 1400, to: 380, q: 3 }); // the power chord's fifth (not on phones)
      M.sub(t, 28 + n, s * 0.9, 0.22);
    },

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const s = M.beat / 4, hot = M.intensity;
      const steps = [...Array(16).keys()];

      if (section === 'intro') {
        if (k === 0) M.crush(t, 40, M.barLen * 4, 0.07, { waves: ['sawtooth', 'sawtooth'], detune: 18, drive: 4, bits: 4, from: 180, to: 3200, q: 8, att: M.barLen * 2, rel: 0.4, wet: 0.4 });
        if (k >= 1) for (const b of [0, 1, 2, 3]) M.kick(t + b * M.beat, 0.5);
        if (k >= 2) for (let e = 0; e < 8; e++) M.hat(t + e * M.beat / 2, e % 2 ? 0.04 : 0.06);
        if (k === 3) for (let r = 0; r < 16; r++) M.snare(t + r * s, 0.06 + r * 0.012);
        return;
      }
      if (section === 'riff' || section === 'lead') {
        const riff = this.riffs[k];
        const vel = section === 'lead' ? 0.047 : 0.068;
        for (const st of steps) {
          const n = riff[st];
          if (n == null) continue;
          this.chug(M, t + st * s, n, n !== 0, vel);
          M.kick(t + st * s, st % 4 === 0 ? 0.55 : 0.32);
        }
        M.snare(t + 4 * s, 0.3); M.snare(t + 12 * s, 0.3);
        if (k === 0) M.hat(t, 0.12, true);
        for (let e = 0; e < (hot > 0.5 ? 16 : 8); e++) M.hat(t + e * (hot > 0.5 ? s : s * 2), 0.04);
        if (section === 'lead') {
          const line = this.lead[k];
          line.forEach((n, e) => {
            if (n == null) return;
            let len = 1; while (e + len < line.length && line[e + len] == null) len++;
            M.crush(t + e * M.beat / 2, 64 + n, len * M.beat / 2 * 0.95, 0.06, { waves: ['square', 'sawtooth'], detune: 9, drive: 4, bits: 6, from: 3800, to: 1600, q: 2, rel: 0.06, wet: 0.3 });
          });
        }
        return;
      }
      if (section === 'grind') { // half-time breakdown: long crushed chords, the filter opening across the bar
        let beat = 0;
        for (const [n, len] of this.grind[k]) {
          const d = len * M.beat;
          M.crush(t + beat * M.beat, 40 + n, d * 0.97, 0.065, { drive: 10, bits: 4, from: 500, to: 3000, q: 6, rel: 0.08 });
          M.crush(t + beat * M.beat, 47 + n, d * 0.97, 0.04, { drive: 10, bits: 4, from: 500, to: 2400, q: 4, rel: 0.08 });
          M.sub(t + beat * M.beat, 28 + n, d * 0.97, 0.26);
          beat += len;
        }
        M.kick(t, 0.6); M.kick(t + 2.5 * M.beat, 0.45); M.snare(t + 2 * M.beat, 0.36);
        for (let q = 0; q < 4; q++) M.hat(t + q * M.beat, 0.07, q === 2);
        return;
      }
      if (section === 'break') { // the floor drops out: a siren, static, stabs
        if (k === 0) { M.noise(t, M.barLen * 2, 0.05, 200, 4000, 3); M.glide(t, 76, 70, M.barLen * 2, 0.035, 'sawtooth'); }
        for (const b of [0, 1, 2, 3]) M.kick(t + b * M.beat, k < 2 ? 0.25 : 0.45);
        M.crush(t, 40 + (k % 2 ? 1 : 0), s * 2, 0.1, { drive: 10, bits: 3, from: 2000, to: 300 });
        M.crush(t + 6 * s, 40 + (k === 3 ? 6 : 0), s * 2, 0.09, { drive: 10, bits: 3, from: 2000, to: 300 });
        for (let c = 0; c < 6; c++) if (Math.random() < 0.5) M.crackle(t + Math.random() * M.barLen, 0.03, 2500 + Math.random() * 2500);
        if (k === 3) for (let r = 0; r < 8; r++) M.snare(t + (8 + r) * s, 0.08 + r * 0.03);
      }
    },
  },
  // ---------------------------------------------------------------------------
  {
    id: 'mire',
    name: 'Iron Mire',
    combat: true,
    mood: 'Battle: an industrial grind of hammered pipes, a crushed bass and low warning beeps in the dark.',
    root: 26,                              // D1
    scale: [0, 2, 3, 5, 6, 8, 10],         // D Locrian-ish: a flat fifth keeps it from ever resolving
    bpm: 104,
    bars: 64,
    form: ['machine', 'machine', 'beeps', 'press', 'beeps', 'press', 'hollow', 'press'],
    // eighth-note bass lines, semitones above D1
    bass: [
      [0, null, 0, 12, null, 0, 1, null],
      [0, null, 0, 12, null, 0, -2, null],
      [0, null, 0, 12, null, 3, 1, null],
      [0, null, 0, 6, null, 5, 1, 0],
    ],
    // low beeps: [16th step, semitones above D2, length in 16ths]
    beeps: [
      [[0, 12, 1], [2, 12, 1], [3, 8, 2]],
      [[8, 6, 1], [9, 6, 1], [11, 11, 2]],
      [[0, 12, 1], [1, 12, 1], [2, 12, 1], [6, 5, 3]],
      [[4, 8, 1], [6, 8, 1], [12, 1, 3]],
    ],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const s = M.beat / 4, hot = M.intensity;
      const full = section === 'press', quiet = section === 'hollow';

      if (k === 0) M.drone(t, this.root, M.barLen * 4, quiet ? 0.18 : 0.12);
      if (k === 0 && !quiet) M.noise(t, M.beat * 1.5, 0.06, 3000, 600, 2); // a hydraulic hiss at each phrase

      // the machine: kick, hammered pipes, a crushed clap
      if (!quiet) {
        for (const st of [0, 3, 6, 10]) M.kick(t + st * s, st === 0 ? 0.55 : 0.38);
        for (const st of [4, 12]) M.clank(t + st * s, 70 + (st === 12 && k === 3 ? 3 : 0) + Math.random() * 0.3, 0.09);
        if (full || section === 'beeps') { M.snare(t + 4 * s, 0.2, 3); M.snare(t + 12 * s, 0.2, 3); }
        for (let st = 1; st < 16; st += 2) M.hat(t + st * s, hot > 0.5 ? 0.05 : 0.025);
      } else {
        M.kick(t, 0.4);
        if (k % 2 === 1) M.metal(t + 2 * M.beat, 57, 0.035);
      }

      // the bass: a crushed saw doubled by a sub
      if (!quiet || k >= 2) {
        const line = this.bass[k];
        line.forEach((n, e) => {
          if (n == null) return;
          let len = 1; while (e + len < line.length && line[e + len] == null) len++;
          const d = len * M.beat / 2 * 0.9;
          M.crush(t + e * M.beat / 2, 38 + n, d, quiet ? 0.04 : 0.062, { waves: ['sawtooth', 'square'], detune: 6, drive: 6, bits: 4, from: 900, to: 180, q: 6 });
          M.sub(t + e * M.beat / 2, 26 + n, d, 0.21);
        });
      }

      // low warning beeps
      if (section === 'beeps' || full || (quiet && k % 2 === 0)) {
        for (const [st, n, len] of this.beeps[k]) M.beep(t + st * s, 38 + n, len * s * 0.8, quiet ? 0.035 : 0.05);
      }

      // the press: a crushed diminished stab every other bar
      if (full && k % 2 === 0) for (const n of [0, 3, 6]) M.crush(t, 50 + n, M.beat * 1.5, 0.045, { drive: 7, bits: 4, from: 1800, to: 300, q: 3, wet: 0.35 });
    },
  },
  // ---------------------------------------------------------------------------
  {
    id: 'breach',
    name: 'Void Breach',
    combat: true,
    mood: 'Battle: hull breach alarms, a galloping crushed riff, blast beats and a diminished lead spiralling down.',
    root: 26,                              // D1
    scale: [0, 1, 3, 5, 6, 8, 10],         // D Locrian: no fifth to stand on
    bpm: 168,
    bars: 64,
    form: ['alarm', 'gallop', 'gallop', 'blast', 'spiral', 'gallop', 'blast', 'spiral'],
    // gallops: 16th steps that sound (the da-da-DUM of a gallop), and the note of each bar (semitones above D2)
    gallop: [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15],
    roots: [0, 0, 1, 3],
    // the spiral: a diminished arpeggio falling in 16ths (semitones above D4)
    spiral: [15, 12, 9, 6, 3, 0, -3, -6],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const s = M.beat / 4, hot = M.intensity, r = this.roots[k];

      if (section === 'alarm') { // a breach siren: two-tone beeps, the kick coming in
        for (let b = 0; b < 4; b++) M.beep(t + b * M.beat, b % 2 ? 57 : 62, M.beat * 0.45, 0.05, 5);
        if (k >= 1) for (const b of [0, 1, 2, 3]) M.kick(t + b * M.beat, 0.45);
        if (k >= 2) M.noise(t, M.barLen, 0.04, 300, 3000, 4);
        if (k === 3) for (let n = 0; n < 16; n++) M.snare(t + n * s, 0.05 + n * 0.014);
        return;
      }
      const vel = section === 'spiral' ? 0.05 : 0.07;
      if (section === 'gallop' || section === 'spiral') {
        for (const st of this.gallop) {
          const accent = st % 4 === 0;
          M.crush(t + st * s, 38 + r, s * (accent ? 1.6 : 0.8), vel * (accent ? 1.15 : 1), { drive: 9, bits: 5, from: accent ? 2400 : 1500, to: 360, q: 5 });
          if (!M.lite && accent) M.crush(t + st * s, 44 + r, s * 1.6, vel * 0.5, { drive: 9, bits: 5, from: 1800, to: 360, q: 3 }); // a tritone above: no comfort
          M.sub(t + st * s, 26 + r, s * 0.9, 0.2);
          M.kick(t + st * s, accent ? 0.5 : 0.3);
        }
        M.snare(t + 4 * s, 0.28); M.snare(t + 12 * s, 0.28);
        for (let e = 0; e < 8; e++) M.hat(t + e * s * 2, 0.04);
        if (k === 0) M.hat(t, 0.12, true);
      }
      if (section === 'blast') { // blast beat: kick on every 16th, snare on every 8th off-beat, a crushed chord held under it
        for (let st = 0; st < 16; st++) M.kick(t + st * s, st % 4 === 0 ? 0.45 : 0.28);
        for (let st = 2; st < 16; st += 4) M.snare(t + st * s, 0.22);
        M.crush(t, 38 + r, M.barLen * 0.98, 0.075, { drive: 10, bits: 4, from: 600, to: 2800, q: 6, rel: 0.1 });
        M.crush(t, 41 + r, M.barLen * 0.98, 0.04, { drive: 10, bits: 4, from: 600, to: 2400, q: 4, rel: 0.1 });
        M.sub(t, 26 + r, M.barLen * 0.98, 0.24);
        for (let e = 0; e < 4; e++) M.hat(t + e * M.beat, 0.06, e === 0);
      }
      if (section === 'spiral') { // the lead spirals down twice a bar, a semitone lower each bar
        for (const half of [0, 8]) this.spiral.forEach((n, e) => {
          M.crush(t + (half + e) * s, 62 + n - k, s * 0.9, 0.045, { waves: ['square', 'sawtooth'], detune: 9, drive: 4, bits: 6, from: 3600, to: 1500, q: 2, wet: 0.3 });
        });
      }
      if (hot > 0.5 && Math.random() < 0.5) M.beep(t + 14 * s, 62, s, 0.035, 5); // the alarm never quite stops
    },
  },
  // ---------------------------------------------------------------------------
  {
    id: 'psalm',
    name: 'Steel Psalm',
    combat: true,
    mood: 'Battle: a war march for the faithful: crushed bass and hammered steel under a choir and brass that will not yield.',
    root: 24,                              // C1
    scale: [0, 2, 3, 5, 7, 8, 11],         // C harmonic minor, like Iron Tide
    bpm: 92,
    bars: 64,
    form: ['muster', 'march', 'march', 'hymn', 'march', 'grind', 'hymn', 'hymn'],
    progression: [0, 5, 3, 4],             // i – VI – iv – V (scale degrees), one a bar
    // the march bass in eighths: chord degree offsets (0 = the chord's root an octave up from C2)
    bass: [0, null, 0, 0, 4, null, 0, null],

    bar(M, t, i) {
      const phrase = Math.floor(i / 4), k = i % 4, section = this.form[phrase % this.form.length];
      const s = M.beat / 4, hot = M.intensity, chord = this.progression[k];

      if (section === 'muster') { // the ranks fall in: a snare roll and a pounding kick
        M.drone(t, this.root + 12, M.barLen, 0.12);
        for (const b of [0, 1, 2, 3]) M.kick(t + b * M.beat, k ? 0.5 : 0.3);
        for (let n = 0; n < (k === 3 ? 16 : 8); n++) M.snare(t + n * (k === 3 ? s : s * 2), 0.06 + (k === 3 ? n * 0.015 : 0), 5);
        if (k >= 2) M.clank(t + 2 * M.beat, 67, 0.07);
        return;
      }
      // the march: kick on every beat, the snare's dotted rhythm, steel hammered on the off-beats
      for (const b of [0, 1, 2, 3]) M.kick(t + b * M.beat, b === 0 ? 0.55 : 0.4);
      for (const st of [4, 7, 12, 14, 15]) M.snare(t + st * s, st === 4 || st === 12 ? 0.26 : 0.12, 4);
      for (const st of [2, 6, 10, 14]) M.clank(t + st * s, 67 + (st === 14 ? 1 : 0), 0.05);
      for (let e = 0; e < 8; e++) M.hat(t + e * s * 2, hot > 0.5 ? 0.05 : 0.03);

      // the crushed bass, doubled by a sub
      this.bass.forEach((o, e) => {
        if (o == null) return;
        let len = 1; while (e + len < this.bass.length && this.bass[e + len] == null) len++;
        const m = M.degree(chord + o, 1), d = len * M.beat / 2 * 0.9;
        M.crush(t + e * M.beat / 2, m, d, section === 'grind' ? 0.075 : 0.06, { waves: ['sawtooth', 'square'], detune: 6, drive: 7, bits: 4, from: 1000, to: 200, q: 5 });
        M.sub(t + e * M.beat / 2, m - 12, d, 0.22);
      });

      if (section === 'hymn') { // the choir and brass take the chord, the faithful singing over the guns
        M.voice(t, M.degree(chord + 2, 3), M.barLen * 0.98, 0.05 + 0.02 * hot, k % 2 ? 'oh' : 'ah', 3);
        M.voice(t, M.degree(chord + 4, 3), M.barLen * 0.98, 0.04 + 0.02 * hot, 'ah', 2);
        M.brass(t, M.degree(chord, 2), M.beat * 1.5, 0.06);
        M.brass(t + M.beat * 2, M.degree(chord + 4, 2), M.beat * 1.5, 0.05);
      }
      if (section === 'grind') { // the hymn breaks into crushed brass stabs
        for (const st of [0, 3, 6, 10]) M.crush(t + st * s, M.degree(chord, 2), s * 2, 0.05, { drive: 8, bits: 4, from: 2400, to: 500, q: 3, wet: 0.25 });
      }
      if (section === 'march' && k === 3) M.beep(t + 12 * s, M.degree(chord + 4, 2), s * 2, 0.04, 5); // a signal from the line
    },
  },
];
