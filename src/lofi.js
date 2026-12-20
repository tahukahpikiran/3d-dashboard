// Musik lofi generatif lokal via WebAudio: tanpa file, tanpa jaringan,
// tanpa API key, tanpa lisensi pihak ketiga. Hanya mulai setelah klik user.
const CHORDS = [
  { bass: 65.41, notes: [261.63, 329.63, 392.0, 493.88] }, // Cmaj7
  { bass: 55.0, notes: [220.0, 261.63, 329.63, 392.0] }, // Am7
  { bass: 43.65, notes: [174.61, 220.0, 261.63, 329.63] }, // Fmaj7
  { bass: 49.0, notes: [196.0, 246.94, 293.66, 329.63] }, // G6
];
const MASTER_GAIN = 0.12;

let ctx = null;
let master = null;
let timers = [];
let sources = new Set();
let desiredOn = false;
let ducked = false; // jeda sementara saat preview video final diputar
let chordIndex = 0;

function tone(freq, { type = 'sine', gain = 0.05, attack = 0.4, hold = 3.4, release = 1.2, delay = 0 } = {}) {
  if (!ctx || !master) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = (Math.random() - 0.5) * 6;
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(gain, start + attack);
  amp.gain.setValueAtTime(gain, start + attack + hold);
  amp.gain.linearRampToValueAtTime(0, start + attack + hold + release);
  osc.connect(amp).connect(master);
  sources.add(osc);
  osc.onended = () => sources.delete(osc);
  osc.start(start);
  osc.stop(start + attack + hold + release + 0.1);
}

function playChord() {
  const chord = CHORDS[chordIndex % CHORDS.length];
  chordIndex += 1;
  tone(chord.bass, { type: 'sine', gain: 0.16, attack: 0.25, hold: 3.2, release: 1.0 });
  chord.notes.forEach((freq, i) => {
    tone(freq, { type: i % 2 ? 'triangle' : 'sine', gain: 0.035, attack: 0.9, hold: 2.8, release: 1.4, delay: i * 0.06 });
  });
  // Arpeggio pelan di atas akor, tidak di setiap ketukan agar tetap santai.
  const arp = [0, 2, 1, 3, 2, 1];
  arp.forEach((noteIndex, step) => {
    if (step % 2 === 1 && Math.random() < 0.35) return;
    tone(chord.notes[noteIndex] * 2, {
      type: 'triangle', gain: 0.018, attack: 0.02, hold: 0.35, release: 0.9, delay: 0.5 + step * 0.62,
    });
  });
}

function startVinylNoise() {
  const length = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = last * 0.96 + white * 0.04;
    data[i] = last * 0.6 + (Math.random() < 0.0004 ? (Math.random() - 0.5) * 0.5 : 0);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2800;
  const amp = ctx.createGain();
  amp.gain.value = 0.012;
  source.connect(filter).connect(amp).connect(master);
  sources.add(source);
  source.onended = () => sources.delete(source);
  source.start();
}

function startEngine() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return false;
  ctx = new AudioCtor();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1800;
  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(0, ctx.currentTime);
  gainNode.gain.linearRampToValueAtTime(MASTER_GAIN, ctx.currentTime + 1.2);
  filter.connect(gainNode).connect(ctx.destination);
  ctx.__lofiGain = gainNode;
  master = filter; // semua nada masuk lewat lowpass lalu master gain
  playChord();
  startVinylNoise();
  timers.push(setInterval(playChord, 4200));
  return true;
}

function stopEngine() {
  timers.forEach(clearInterval);
  timers = [];
  if (!ctx) return;
  const closing = ctx;
  const gainNode = closing.__lofiGain;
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
