// Plasma Burns: Voyager battle track (js/tracks.js, id 'plasma'), translated for https://strudel.cc
// Paste the whole file into the Strudel REPL and press Ctrl+Enter.
//
// Same notes, rhythms and form as the game: 150 BPM, E Phrygian, 32 bars
// (intro · riff · riff · breakdown · lead · riff · break · lead), four bars each; it loops.
// One cycle = one bar of 4/4. Riff numbers are semitones above E (riffs on E2 = MIDI 40,
// sub bass on E1 = 28, lead on E4 = 64), exactly as in the game's code.
// The game's synth (detuned saw + square → soft clipping → bit crusher → sweeping lowpass)
// becomes .s("sawtooth,square") .shape() .crush() .lpf() .lpenv() here. Drums use Strudel's
// TR-909 samples instead of the game's synthesised kick, snare and hats.

setcpm(150 / 4)

// ---------- the material ----------
// 16th-note riffs, one per bar (~ = rest). Low chugs on the root; accents on the flat 2nd (1),
// minor 3rd (3), 4th (5), tritone (6), 5th (7) and flat 6th (8).
const riff = "<[0 0 ~ 0 0 ~ 0 0 ~ 0 0 ~ 1 ~ 0 ~] [0 0 ~ 0 0 ~ 0 0 3 ~ 3 ~ 1 1 ~ ~] [0 0 ~ 0 0 ~ 0 0 ~ 0 0 ~ 6 ~ 5 ~] [0 ~ 0 0 ~ 0 0 ~ 8 ~ 7 ~ 6 ~ 1 ~]>"
// the power chord's fifth (+7), only under the low chugs (root and flat 2nd), like the game
const fifth = "<[7 7 ~ 7 7 ~ 7 7 ~ 7 7 ~ 8 ~ 7 ~] [7 7 ~ 7 7 ~ 7 7 ~ ~ ~ ~ 8 8 ~ ~] [7 7 ~ 7 7 ~ 7 7 ~ 7 7 ~ ~ ~ ~ ~] [7 ~ 7 7 ~ 7 7 ~ ~ ~ ~ ~ ~ ~ 8 ~]>"
// the double kick follows every chug
const kicks = "<[bd bd ~ bd bd ~ bd bd ~ bd bd ~ bd ~ bd ~] [bd bd ~ bd bd ~ bd bd bd ~ bd ~ bd bd ~ ~] [bd bd ~ bd bd ~ bd bd ~ bd bd ~ bd ~ bd ~] [bd ~ bd bd ~ bd bd ~ bd ~ bd ~ bd ~ bd ~]>"
// the half-time breakdown's chords (@ = length in half bars / beats)
const grind = "<[0 1] [0 6] [0 1] [8@2 7 6]>"
// the lead, in eighth notes (@ = held)
const lead = "<[7@2 8 7 5@2 3 1] [0@3 1 3@2 1@2] [7@2 8 10 12@2 10 8] [7@2 6@2 1@2 0@2]>"

// accents ring longer and brighter than the low chugs
const isLow = (n) => Number(n) === 0

// ---------- the instruments ----------
const chugs = (vel) => note(riff.add(40)).s("sawtooth,square")
  .decay(riff.fmap((n) => (isLow(n) ? 0.085 : 0.17))).sustain(0)
  .lpf(380).lpenv(riff.fmap((n) => (isLow(n) ? 2 : 3))).lpd(0.1).lpq(5)
  .shape(0.75).crush(5).gain(0.5).velocity(vel)

const fifths = (vel) => note(fifth.add(40)).s("sawtooth,square")
  .decay(0.085).sustain(0)
  .lpf(380).lpenv(2).lpd(0.1).lpq(3)
  .shape(0.75).crush(5).gain(0.28).velocity(vel)

const sub = note(riff.add(28)).s("triangle").decay(0.09).sustain(0).shape(0.3).gain(0.75)

const drums = stack(
  s(kicks).bank("RolandTR909").shape(0.3).gain(0.85),
  s("~ sd ~ sd").bank("RolandTR909").crush(4).gain(0.7),   // snare on 2 and 4
  s("hh*8").bank("RolandTR909").gain(0.35),
  s("<cr ~ ~ ~>").bank("RolandTR909").gain(0.45),         // a crash at each phrase
)

// ---------- the sections (four bars each) ----------
// intro: a crushed drone opening up over two bars, the kick from bar 2, hats from bar 3, a snare roll in bar 4
const intro = stack(
  note("40").slow(4).s("sawtooth,sawtooth").attack(3.2).release(0.4)
    .lpf(180).lpenv(5).lpa(3.2).lpq(8).shape(0.5).crush(4).room(0.4).gain(0.35),
  s("<~ bd*4 bd*4 bd*4>").bank("RolandTR909").shape(0.3).gain(0.8),
  s("<~ ~ hh*8 hh*8>").bank("RolandTR909").gain(0.3),
  s("<~ ~ ~ sd*16>").bank("RolandTR909").crush(4).gain(saw.range(0.15, 0.75)),
)

// riff: chugs, fifths, sub and the double-kick kit
const riffs = (vel = 1) => stack(chugs(vel), fifths(vel), sub, drums)

// breakdown: long crushed power chords, the filter opening across each chord; kick on 1 and the "and" of 3
const breakdown = stack(
  note(grind.add(40)).s("sawtooth,square").lpf(500).lpenv(3).lpa(0.9).lpq(6)
    .shape(0.8).crush(4).release(0.08).gain(0.45),
  note(grind.add(47)).s("sawtooth,square").lpf(500).lpenv(3).lpa(0.9).lpq(4)
    .shape(0.8).crush(4).release(0.08).gain(0.27),
  note(grind.add(28)).s("triangle").shape(0.3).gain(0.75),
  s("bd ~ ~ ~ ~ ~ ~ ~ ~ ~ bd ~ ~ ~ ~ ~").bank("RolandTR909").shape(0.3).gain(0.9),
  s("~ ~ sd ~").bank("RolandTR909").crush(4).gain(0.8),
  s("hh hh oh hh").bank("RolandTR909").gain(0.4),
)

// lead: the riff a little quieter, a dissonant square/saw lead screaming over it
const leadLine = note(lead.add(64)).s("square,sawtooth")
  .lpf(1600).lpenv(1.5).lpd(0.25).lpq(2)
  .shape(0.5).crush(6).release(0.06).room(0.3).gain(0.3)
const leadPart = stack(riffs(0.7), leadLine)

// break: the floor drops out: static and a falling siren over bars 1–2, stabs, a snare roll into the next section
const breakPart = stack(
  s("bd*4").bank("RolandTR909").shape(0.3).gain("<0.45 0.45 0.8 0.8>"),
  note("<[40 ~ ~ ~ ~ ~ 40 ~ ~ ~ ~ ~ ~ ~ ~ ~] [41 ~ ~ ~ ~ ~ 40 ~ ~ ~ ~ ~ ~ ~ ~ ~] [40 ~ ~ ~ ~ ~ 40 ~ ~ ~ ~ ~ ~ ~ ~ ~] [41 ~ ~ ~ ~ ~ 46 ~ ~ ~ ~ ~ ~ ~ ~ ~]>")
    .s("sawtooth,square").decay(0.2).sustain(0).lpf(300).lpenv(3).lpd(0.2).shape(0.8).crush(3).gain(0.5),
  s("white").lpf(saw.range(200, 4000).slow(2)).lpq(3).gain(0.1).mask("<1 1 0 0>"),
  note(saw.range(76, 70).slow(2).segment(32)).s("sawtooth").lpf(2500).gain(0.12).mask("<1 1 0 0>"),
  s("<~ ~ ~ [~ sd*8]>").bank("RolandTR909").crush(4).gain(saw.range(0.25, 0.9)),
)

// ---------- the form: 32 bars, then it loops ----------
arrange(
  [4, intro],
  [8, riffs()],
  [4, breakdown],
  [4, leadPart],
  [4, riffs()],
  [4, breakPart],
  [4, leadPart],
).room(0.12).postgain(0.9)
