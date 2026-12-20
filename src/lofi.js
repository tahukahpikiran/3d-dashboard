// Musik piano generatif lokal via WebAudio, terinspirasi suasana film
// animasi pedesaan: waltz 3/4, piano, strings lembut, flute, dan music box.
// Melodinya orisinal dan dihasilkan kode; tanpa file, jaringan, API key,
// atau lisensi pihak ketiga. Hanya mulai setelah klik user.

const BPM = 72;
const BEAT = 60 / BPM;
const BAR = BEAT * 3;
const MASTER_GAIN = 0.22;

// Akor dalam MIDI: bass, nada akor piano, dan nada pad strings.
// Progresi hangat I-vi-IV-V dengan warna add9/maj7 dan variasi frasa.
const CHORDS = {
  C: { bass: 48, notes: [60, 64, 67, 74], pad: [60, 64, 67] }, // Cadd9
  Am: { bass: 45, notes: [57, 60, 64, 67], pad: [57, 60, 64] }, // Am7
  F: { bass: 41, notes: [53, 57, 60, 64], pad: [53, 57, 60] }, // Fmaj7
  G: { bass: 43, notes: [55, 59, 62, 64], pad: [55, 59, 62] }, // G6
  Dm: { bass: 50, notes: [62, 65, 69, 72], pad: [62, 65, 69] }, // Dm7
  Em: { bass: 52, notes: [59, 62, 64, 67], pad: [59, 62, 64] }, // Em7
};
const SECTIONS = [
  ['C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G'],
  ['F', 'Em', 'Dm', 'C', 'F', 'G', 'C', 'Am'],
  ['Dm', 'G', 'C', 'Am', 'F', 'Em', 'Dm', 'G'],
];
// Modulasi ringan tiap satu putaran penuh tiga bagian, lalu kembali.
const KEY_OFFSETS = [0, 0, 2, 0];
// Tangga pentatonik mayor untuk melodi flute yang melangkah kecil.
const MELODY_SCALE = [72, 74, 76, 79, 81, 84, 86, 88];

let ctx = null;
let master = null;
let timers = [];
let sources = new Set();
let desiredOn = false;
let ducked = false; // jeda sementara saat preview video final diputar
let barIndex = 0;
let nextBarTime = 0;
let melodyDegree = 3;
let phraseBarsLeft = 0;
let restBarsLeft = 0;

const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
const pick = (items) => items[Math.floor(Math.random() * items.length)];

function track(source) {
  sources.add(source);
  source.onended = () => sources.delete(source);
  return source;
}

function envelope(gainNode, start, peak, attack, decayTo, duration) {
  gainNode.gain.setValueAtTime(0.0001, start);
  gainNode.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + attack);
  gainNode.gain.exponentialRampToValueAtTime(Math.max(decayTo, 0.0001), start + duration);
}

/** Piano: fundamental + harmonik, attack cepat, decay panjang. */
function piano(midi, start, gain = 0.07, duration = 2.4) {
  if (!ctx || !master) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2600;
  filter.connect(master);
  [[1, 'triangle', 1], [2, 'sine', 0.34], [3, 'sine', 0.11]].forEach(([ratio, type, level]) => {
    const osc = track(ctx.createOscillator());
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq(midi) * ratio;
    envelope(amp, start, gain * level, 0.008, 0.0001, duration);
    osc.connect(amp).connect(filter);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  });
}

/** Harpa: petikan sine jernih untuk arpeggio sesekali. */
function harp(midi, start) {
  if (!ctx || !master) return;
  const osc = track(ctx.createOscillator());
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq(midi);
  envelope(amp, start, 0.026, 0.005, 0.0001, 1.5);
  osc.connect(amp).connect(master);
  osc.start(start);
  osc.stop(start + 1.55);
}

/** Strings pad: sawtooth detuned sangat pelan lewat lowpass. */
function strings(midiNotes, start) {
  if (!ctx || !master) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 850;
  filter.connect(master);
  midiNotes.forEach((midi) => {
    [-5, 5].forEach((cents) => {
      const osc = track(ctx.createOscillator());
      const amp = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq(midi);
      osc.detune.value = cents;
      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.exponentialRampToValueAtTime(0.0075, start + 0.9);
      amp.gain.setValueAtTime(0.0075, start + BAR - 0.5);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + BAR + 0.7);
      osc.connect(amp).connect(filter);
      osc.start(start);
      osc.stop(start + BAR + 0.75);
    });
  });
}

/** Flute bermelodi + music box satu oktaf di atasnya, sangat pelan. */
function flute(midi, start, beats) {
  if (!ctx || !master) return;
  const duration = beats * BEAT;
  const osc = track(ctx.createOscillator());
  const body = track(ctx.createOscillator());
  const amp = ctx.createGain();
  osc.type = 'sine';
  body.type = 'triangle';
  osc.frequency.value = freq(midi);
  body.frequency.value = freq(midi);
  const bodyAmp = ctx.createGain();
  bodyAmp.gain.value = 0.22;
  // Vibrato halus yang masuk setelah nada berjalan.
  const lfo = track(ctx.createOscillator());
  const lfoGain = ctx.createGain();
  lfo.frequency.value = 5;
  lfoGain.gain.setValueAtTime(0, start);
  lfoGain.gain.linearRampToValueAtTime(4, start + Math.min(0.45, duration));
  lfo.connect(lfoGain);
  lfoGain.connect(osc.detune);
  lfoGain.connect(body.detune);
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(0.075, start + 0.09);
  amp.gain.setValueAtTime(0.075, start + Math.max(0.1, duration - 0.22));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration + 0.18);
  osc.connect(amp);
  body.connect(bodyAmp).connect(amp);
  amp.connect(master);
  [osc, body, lfo].forEach((source) => { source.start(start); source.stop(start + duration + 0.25); });
  // Music box: kilau harmonik tinggi yang cepat memudar.
  const box = track(ctx.createOscillator());
  const boxAmp = ctx.createGain();
  box.type = 'sine';
  box.frequency.value = freq(midi + 12);
  envelope(boxAmp, start, 0.016, 0.004, 0.0001, Math.min(1.1, duration + 0.4));
  box.connect(boxAmp).connect(master);
  box.start(start);
  box.stop(start + Math.min(1.1, duration + 0.4) + 0.05);
}

/**
 * Frasa melodi orisinal 2-3 bar, lalu istirahat 1-2 bar.
 * Langkah kecil di tangga pentatonik, ritme waltz, jeda napas di akhir frasa.
 */
function scheduleMelodyBar(start, keyOffset) {
  if (restBarsLeft > 0) {
    restBarsLeft -= 1;
    return;
  }
  if (phraseBarsLeft <= 0) {
    phraseBarsLeft = pick([2, 3, 3]);
    melodyDegree = pick([2, 3, 4]);
  }
  phraseBarsLeft -= 1;
  const lastBarOfPhrase = phraseBarsLeft === 0;
  let beat = 0;
  while (beat < 3) {
    const remaining = 3 - beat;
    const duration = lastBarOfPhrase && beat === 0
      ? pick([2, 3])
      : pick([1, 1, 1, 2].filter((value) => value <= remaining));
    if (Math.random() > 0.14) {
      flute(MELODY_SCALE[melodyDegree] + keyOffset, start + beat * BEAT, duration);
    }
    const step = pick([-2, -1, -1, 0, 1, 1, 2]);
    melodyDegree = Math.min(MELODY_SCALE.length - 1, Math.max(0, melodyDegree + step));
    beat += duration;
  }
  if (lastBarOfPhrase) restBarsLeft = pick([1, 1, 2]);
}

function scheduleBar(start) {
  const section = SECTIONS[Math.floor(barIndex / 8) % SECTIONS.length];
  const chord = CHORDS[section[barIndex % 8]];
  const cycle = Math.floor(barIndex / (SECTIONS.length * 8));
  const keyOffset = KEY_OFFSETS[cycle % KEY_OFFSETS.length];
  // Waltz: bass piano di ketukan 1, akor lembut di ketukan 2 dan 3.
  piano(chord.bass + keyOffset, start, 0.17, 2.6);
  [1, 2].forEach((beat) => {
    chord.notes.forEach((midi, i) => {
      piano(midi + keyOffset, start + beat * BEAT + i * 0.012, beat === 1 ? 0.045 : 0.038, 1.9);
    });
  });
  strings(chord.pad.map((midi) => midi + keyOffset), start);
  // Arpeggio harpa sesekali, menaiki nada akor.
  if (barIndex % 2 === 1 && Math.random() > 0.3) {
    chord.notes.forEach((midi, i) => {
      harp(midi + 12 + keyOffset, start + (0.5 + i * 0.5) * BEAT);
    });
  }
  scheduleMelodyBar(start, keyOffset);
  barIndex += 1;
}

function scheduler() {
  if (!ctx) return;
  while (nextBarTime < ctx.currentTime + 0.7) {
    scheduleBar(nextBarTime);
    nextBarTime += BAR;
  }
}

/** Reverb ringan: impulse noise buatan kode, sekitar 1,8 detik. */
function makeReverb() {
  const length = Math.floor(ctx.sampleRate * 1.8);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2.4;
    }
  }
  const convolver = ctx.createConvolver();
  convolver.buffer = impulse;
  return convolver;
}

function startEngine() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return false;
  ctx = new AudioCtor();
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.ratio.value = 4;
  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(0, ctx.currentTime);
  gainNode.gain.linearRampToValueAtTime(MASTER_GAIN, ctx.currentTime + 1.4);
  compressor.connect(gainNode).connect(ctx.destination);
  ctx.__ambienceGain = gainNode;
  // Jalur kering + reverb basah pelan, keduanya ke compressor.
  const dry = ctx.createGain();
  dry.gain.value = 0.88;
  dry.connect(compressor);
  const wet = ctx.createGain();
  wet.gain.value = 0.2;
  const reverb = makeReverb();
  reverb.connect(wet).connect(compressor);
  master = ctx.createGain();
  master.connect(dry);
  master.connect(reverb);
  barIndex = 0;
  phraseBarsLeft = 0;
  restBarsLeft = 0;
  nextBarTime = ctx.currentTime + 0.08;
  scheduler();
  timers.push(setInterval(scheduler, 250));
  return true;
}

function stopEngine() {
  timers.forEach(clearInterval);
  timers = [];
  if (!ctx) return;
  const closing = ctx;
  const gainNode = closing.__ambienceGain;
  try {
    if (gainNode) {
      gainNode.gain.cancelScheduledValues(closing.currentTime);
      gainNode.gain.setValueAtTime(gainNode.gain.value, closing.currentTime);
      gainNode.gain.linearRampToValueAtTime(0, closing.currentTime + 0.35);
    }
  } catch { /* abaikan */ }
  sources.forEach((source) => { try { source.stop(closing.currentTime + 0.4); } catch { /* sudah berhenti */ } });
  sources = new Set();
  ctx = null;
  master = null;
  setTimeout(() => { closing.close().catch(() => {}); }, 500);
}

function syncEngine() {
  const shouldPlay = desiredOn && !ducked;
  if (shouldPlay && !ctx) startEngine();
  if (!shouldPlay && ctx) stopEngine();
}

export function toggleLofi() {
  desiredOn = !desiredOn;
  syncEngine();
  return desiredOn;
}

export function lofiOn() {
  return desiredOn;
}

/** Jeda musik saat preview final diputar; lanjut lagi sesudahnya bila tadi hidup. */
export function duckLofi(duck) {
  ducked = Boolean(duck);
  syncEngine();
}
