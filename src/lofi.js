// Musik piano generatif lokal via WebAudio, terinspirasi suasana film
// animasi pedesaan: waltz 3/4, piano, strings lembut, flute, dan music box.
// Melodinya orisinal dan dihasilkan kode; tanpa file, jaringan, API key,
// atau lisensi pihak ketiga. Hanya mulai setelah klik user.

const BPM = 72;
const BEAT = 60 / BPM;
const BAR = BEAT * 3;
const MASTER_GAIN = 0.24;
// Jadwalkan cukup jauh ke depan agar frame 3D yang berat atau tab yang
// sibuk tidak membuat nada terlambat, terpotong, atau menumpuk.
const SCHEDULE_INTERVAL_MS = 100;
const SCHEDULE_LOOKAHEAD = 0.9;
const MIN_SCHEDULE_LEAD = 0.14;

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

/**
 * Envelope bebas klik: mulai tepat dari nol, attack linear yang cukup
 * panjang, lalu decay eksponensial halus dengan setTargetAtTime.
 * Oscillator baru dihentikan setelah gain praktis nol.
 */
function envelope(gainNode, start, peak, attack, duration) {
  const safeAttack = Math.max(attack, 0.012);
  gainNode.gain.setValueAtTime(0, start);
  gainNode.gain.linearRampToValueAtTime(peak, start + safeAttack);
  gainNode.gain.setTargetAtTime(0, start + safeAttack, Math.max(duration / 3.6, 0.08));
}

/** Piano: fundamental + harmonik, attack cepat, decay panjang. */
function piano(midi, start, gain = 0.07, duration = 2.4) {
  if (!ctx || !master) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2150;
  filter.Q.value = 0.25;
  filter.connect(master);
  [[1, 'triangle', 1], [2, 'sine', 0.22], [3, 'sine', 0.055]].forEach(([ratio, type, level]) => {
    const osc = track(ctx.createOscillator());
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq(midi) * ratio;
    envelope(amp, start, gain * level, 0.016, duration);
    osc.connect(amp).connect(filter);
    osc.start(start);
    osc.stop(start + duration + 0.45);
  });
}

/** Harpa: petikan sine lembut untuk arpeggio sesekali. */
function harp(midi, start) {
  if (!ctx || !master) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2400;
  filter.Q.value = 0.25;
  filter.connect(master);
  const osc = track(ctx.createOscillator());
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq(midi);
  envelope(amp, start, 0.021, 0.014, 1.5);
  osc.connect(amp).connect(filter);
  osc.start(start);
  osc.stop(start + 1.95);
}

/**
 * Strings pad: triangle detuned sangat tipis lewat lowpass rendah.
 * Triangle menghindari harmonik kasar sawtooth yang terdengar seperti
 * desis "sret", dan ekornya overlap ke bar berikut sebagai crossfade.
 */
function strings(midiNotes, start) {
  if (!ctx || !master) return;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 620;
  filter.Q.value = 0.3;
  filter.connect(master);
  midiNotes.forEach((midi) => {
    [-3, 3].forEach((cents) => {
      const osc = track(ctx.createOscillator());
      const amp = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq(midi);
      osc.detune.value = cents;
      amp.gain.setValueAtTime(0, start);
      amp.gain.linearRampToValueAtTime(0.011, start + 1.15);
      amp.gain.setValueAtTime(0.011, start + BAR - 0.15);
      amp.gain.setTargetAtTime(0, start + BAR - 0.15, 0.34);
      osc.connect(amp).connect(filter);
      osc.start(start);
      osc.stop(start + BAR + 1.25);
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
  lfo.frequency.value = 4.6;
  lfoGain.gain.setValueAtTime(0, start);
  lfoGain.gain.setTargetAtTime(3, start + 0.18, 0.22);
  lfo.connect(lfoGain);
  lfoGain.connect(osc.detune);
  lfoGain.connect(body.detune);
  const releaseStart = start + Math.max(0.16, duration - 0.16);
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(0.078, start + 0.13);
  amp.gain.setValueAtTime(0.078, releaseStart);
  amp.gain.setTargetAtTime(0, releaseStart, 0.14);
  const fluteFilter = ctx.createBiquadFilter();
  fluteFilter.type = 'lowpass';
  fluteFilter.frequency.value = 3600;
  fluteFilter.Q.value = 0.25;
  fluteFilter.connect(master);
  osc.connect(amp);
  body.connect(bodyAmp).connect(amp);
  amp.connect(fluteFilter);
  [osc, body, lfo].forEach((source) => { source.start(start); source.stop(start + duration + 0.65); });
  // Music box: kilau sangat pelan dan gelap, bukan harmonik tajam.
  const boxFilter = ctx.createBiquadFilter();
  boxFilter.type = 'lowpass';
  boxFilter.frequency.value = 2900;
  boxFilter.Q.value = 0.25;
  boxFilter.connect(master);
  const box = track(ctx.createOscillator());
  const boxAmp = ctx.createGain();
  box.type = 'sine';
  box.frequency.value = freq(midi + 12);
  const boxDuration = Math.min(1.1, duration + 0.4);
  envelope(boxAmp, start, 0.0075, 0.014, boxDuration);
  box.connect(boxAmp).connect(boxFilter);
  box.start(start);
  box.stop(start + boxDuration + 0.45);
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
  const now = ctx.currentTime;
  // Bila main thread sempat tertahan lebih lama dari lookahead, lewati
  // bar yang sudah lewat. Menjadwalkannya di masa lalu membuat browser
  // memutar sisa envelope sekaligus sebagai klik/putus, dan mengejar
  // semua bar lama membuat nada bertumpuk.
  if (nextBarTime < now + MIN_SCHEDULE_LEAD) {
    const missedBars = Math.max(0, Math.floor((now - nextBarTime) / BAR));
    barIndex += missedBars;
    nextBarTime = now + MIN_SCHEDULE_LEAD;
  }
  while (nextBarTime < now + SCHEDULE_LOOKAHEAD) {
    scheduleBar(nextBarTime);
    nextBarTime += BAR;
  }
}

/**
 * Reverb ringan dengan impulse yang sudah digelapkan.
 * White noise mentah pada impulse membuat ekor reverb berdesis;
 * one-pole lowpass di sini membuang sebagian besar energi frekuensi
 * tinggi sebelum impulse dipakai, dan decay-nya dibuat lebih halus.
 */
function makeReverb() {
  const length = Math.floor(ctx.sampleRate * 1.55);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    let smoothed = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      smoothed += 0.16 * (white - smoothed);
      const fadeIn = Math.min(1, i / (ctx.sampleRate * 0.012));
      data[i] = smoothed * 1.9 * fadeIn * (1 - i / length) ** 3;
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
  // Compressor hanya pengaman puncak, bukan pembentuk volume: threshold
  // dan ratio lembut agar tidak ada pumping yang terdengar berdenyut.
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -24;
  compressor.knee.value = 18;
  compressor.ratio.value = 2;
  compressor.attack.value = 0.02;
  compressor.release.value = 0.35;
  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(0, ctx.currentTime);
  gainNode.gain.linearRampToValueAtTime(MASTER_GAIN, ctx.currentTime + 1.4);
  compressor.connect(gainNode).connect(ctx.destination);
  ctx.__ambienceGain = gainNode;
  // Jalur kering dominan + reverb basah sangat pelan.
  const dry = ctx.createGain();
  dry.gain.value = 0.94;
  dry.connect(compressor);
  const wet = ctx.createGain();
  wet.gain.value = 0.09;
  const reverb = makeReverb();
  const wetFilter = ctx.createBiquadFilter();
  wetFilter.type = 'lowpass';
  wetFilter.frequency.value = 2400;
  wetFilter.Q.value = 0.25;
  reverb.connect(wetFilter).connect(wet).connect(compressor);
  // Lowpass master membuang sisa desis paling tinggi tanpa mendemkan piano.
  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 5200;
  masterFilter.Q.value = 0.25;
  masterFilter.connect(dry);
  masterFilter.connect(reverb);
  master = ctx.createGain();
  master.connect(masterFilter);
  barIndex = 0;
  phraseBarsLeft = 0;
  restBarsLeft = 0;
  nextBarTime = ctx.currentTime + 0.18;
  scheduler();
  timers.push(setInterval(scheduler, SCHEDULE_INTERVAL_MS));
  return true;
}

function stopEngine() {
  timers.forEach(clearInterval);
  timers = [];
  if (!ctx) return;
  const closing = ctx;
  const gainNode = closing.__ambienceGain;
  try {
    // setTargetAtTime mengikuti nilai gain saat ini tanpa lompatan,
    // termasuk bila musik dimatikan di tengah fade-in.
    if (gainNode) gainNode.gain.setTargetAtTime(0, closing.currentTime, 0.09);
  } catch { /* abaikan */ }
  sources.forEach((source) => { try { source.stop(closing.currentTime + 0.6); } catch { /* sudah berhenti */ } });
  sources = new Set();
  ctx = null;
  master = null;
  setTimeout(() => { closing.close().catch(() => {}); }, 750);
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
