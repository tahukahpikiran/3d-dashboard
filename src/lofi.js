// Musik piano generatif lokal, terinspirasi suasana film animasi pedesaan.
// Melodinya orisinal dan dihasilkan kode; tanpa file, jaringan, API key,
// atau lisensi pihak ketiga. Hanya mulai setelah klik user.
//
// Arsitektur stabil untuk HP: satu loop 16 bar dirender sekali secara
// offline dengan OfflineAudioContext, hasilnya disimpan di IndexedDB
// browser yang sama agar refresh tidak generate ulang, lalu diputar oleh satu
// AudioBufferSourceNode loop. Selama pemutaran tidak ada scheduler,
// interval, oscillator baru, atau convolver live yang bisa tersendat
// oleh render 3D dan membuat bunyi sret/putus di Android.

const BPM = 72;
const BEAT = 60 / BPM;
const BAR = BEAT * 3;
const BARS = 16;
const LOOP_SECONDS = BAR * BARS; // 40 detik
const MASTER_GAIN = 0.3;
const NORMALIZED_PEAK = 0.8;
// Naikkan versi ini bila komposisi loop berubah; cache lama diabaikan.
const COMPOSITION_VERSION = 1;
const CACHE_DB = 'tahukah-pikiran-ambience';
const CACHE_STORE = 'buffers';
const CACHE_KEY = 'ambience-loop';

// Akor dalam MIDI: bass, nada akor piano, dan nada pad lembut.
// Progresi hangat I-vi-IV-V dengan warna add9/maj7 dan variasi frasa.
const CHORDS = {
  C: { bass: 48, notes: [60, 64, 67, 74], pad: [60, 64, 67] }, // Cadd9
  Am: { bass: 45, notes: [57, 60, 64, 67], pad: [57, 60, 64] }, // Am7
  F: { bass: 41, notes: [53, 57, 60, 64], pad: [53, 57, 60] }, // Fmaj7
  G: { bass: 43, notes: [55, 59, 62, 64], pad: [55, 59, 62] }, // G6
  Dm: { bass: 50, notes: [62, 65, 69, 72], pad: [62, 65, 69] }, // Dm7
  Em: { bass: 52, notes: [59, 62, 64, 67], pad: [59, 62, 64] }, // Em7
};
const PROGRESSION = [
  'C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G',
  'F', 'Em', 'Dm', 'C', 'F', 'G', 'C', 'Am',
];
// Frasa melodi orisinal: [bar mulai, [[ketukan, durasi ketukan, MIDI], ...]].
// Ada jeda napas antarfrasa agar backsound tidak terasa ramai.
const MELODY_PHRASES = [
  [0, [[0, 2, 76], [2, 1, 74]]],
  [1, [[0, 1, 72], [1, 2, 74]]],
  [3, [[0, 2, 79], [2, 1, 76]]],
  [4, [[0, 3, 74]]],
  [6, [[0, 1, 81], [1, 1, 79], [2, 1, 76]]],
  [8, [[0, 2, 77], [2, 1, 76]]],
  [10, [[0, 1, 74], [1, 2, 72]]],
  [12, [[0, 2, 76], [2, 1, 79]]],
  [14, [[0, 3, 76]]],
];

let ctx = null;
let masterGain = null;
let source = null;
let bufferCache = null;
let renderPromise = null;
let desiredOn = false;
let ducked = false; // jeda sementara saat preview video final diputar
let playbackGeneration = 0;
let duckTimer = null;
const listeners = new Set();

const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

function notify() {
  listeners.forEach((listener) => {
    try { listener(desiredOn); } catch { /* pendengar UI tidak boleh merusak audio */ }
  });
}

/** Dengarkan perubahan hidup/mati, termasuk bila context ditutup browser. */
export function onLofiState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setDesiredOn(value) {
  desiredOn = Boolean(value);
  notify();
}

/**
 * Jadwalkan satu suara beserta ekor wrap-around-nya. Nada yang ekornya
 * melewati akhir loop juga dijadwalkan satu loop lebih awal, sehingga
 * sisa bunyinya muncul di awal buffer dan sambungan loop mulus.
 */
const RENDER_OFFSET = 4;

function scheduleWrapped(start, tailSeconds, createVoice) {
  createVoice(start + RENDER_OFFSET);
  if (start + tailSeconds > LOOP_SECONDS) createVoice(start + RENDER_OFFSET - LOOP_SECONDS);
}

function envelope(gainNode, start, peak, attack, duration) {
  const safeAttack = Math.max(attack, 0.015);
  gainNode.gain.setValueAtTime(0, start);
  gainNode.gain.linearRampToValueAtTime(peak, start + safeAttack);
  gainNode.gain.setTargetAtTime(0, start + safeAttack, Math.max(duration / 4, 0.09));
}

function piano(offline, bus, midi, start, gain, duration, pan = 0) {
  scheduleWrapped(start, duration + 0.8, (voiceStart) => {
    const panner = offline.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(bus);
    [[1, 'triangle', 1], [2, 'sine', 0.16]].forEach(([ratio, type, level]) => {
      const osc = offline.createOscillator();
      const amp = offline.createGain();
      osc.type = type;
      osc.frequency.value = freq(midi) * ratio;
      envelope(amp, voiceStart, gain * level, 0.018, duration);
      osc.connect(amp).connect(panner);
      osc.start(voiceStart);
      osc.stop(voiceStart + duration + 0.8);
    });
  });
}

function harp(offline, bus, midi, start, pan) {
  const duration = 1.5;
  scheduleWrapped(start, duration + 0.6, (voiceStart) => {
    const panner = offline.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(bus);
    const osc = offline.createOscillator();
    const amp = offline.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq(midi);
    envelope(amp, voiceStart, 0.016, 0.02, duration);
    osc.connect(amp).connect(panner);
    osc.start(voiceStart);
    osc.stop(voiceStart + duration + 0.6);
  });
}

function pad(offline, bus, midiNotes, start) {
  const tail = BAR + 1.3;
  scheduleWrapped(start, tail, (voiceStart) => {
    midiNotes.forEach((midi, index) => {
      [-2, 2].forEach((cents) => {
        const osc = offline.createOscillator();
        const amp = offline.createGain();
        const panner = offline.createStereoPanner();
        osc.type = 'triangle';
        osc.frequency.value = freq(midi);
        osc.detune.value = cents;
        panner.pan.value = [-0.25, 0, 0.25][index % 3];
        amp.gain.setValueAtTime(0, voiceStart);
        amp.gain.linearRampToValueAtTime(0.009, voiceStart + 1.05);
        amp.gain.setValueAtTime(0.009, voiceStart + BAR - 0.2);
        amp.gain.setTargetAtTime(0, voiceStart + BAR - 0.2, 0.32);
        osc.connect(amp).connect(panner).connect(bus);
        osc.start(voiceStart);
        osc.stop(voiceStart + tail);
      });
    });
  });
}

function flute(offline, bus, midi, start, beats) {
  const duration = beats * BEAT;
  const tail = duration + 0.7;
  scheduleWrapped(start, tail, (voiceStart) => {
    const amp = offline.createGain();
    const releaseStart = voiceStart + Math.max(0.2, duration - 0.18);
    amp.gain.setValueAtTime(0, voiceStart);
    amp.gain.linearRampToValueAtTime(0.062, voiceStart + 0.13);
    amp.gain.setValueAtTime(0.062, releaseStart);
    amp.gain.setTargetAtTime(0, releaseStart, 0.13);
    amp.connect(bus);

    const osc = offline.createOscillator();
    const body = offline.createOscillator();
    const bodyAmp = offline.createGain();
    osc.type = 'sine';
    body.type = 'triangle';
    osc.frequency.value = freq(midi);
    body.frequency.value = freq(midi);
    bodyAmp.gain.value = 0.16;

    const lfo = offline.createOscillator();
    const lfoGain = offline.createGain();
    lfo.frequency.value = 4.4;
    lfoGain.gain.setValueAtTime(0, voiceStart);
    lfoGain.gain.setTargetAtTime(2.4, voiceStart + 0.2, 0.22);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.detune);
    lfoGain.connect(body.detune);

    osc.connect(amp);
    body.connect(bodyAmp).connect(amp);
    [osc, body, lfo].forEach((node) => {
      node.start(voiceStart);
      node.stop(voiceStart + tail);
    });

    // Music box sangat pelan satu oktaf di atas melodi.
    const box = offline.createOscillator();
    const boxAmp = offline.createGain();
    box.type = 'sine';
    box.frequency.value = freq(midi + 12);
    envelope(boxAmp, voiceStart, 0.0055, 0.02, Math.min(1.1, duration + 0.35));
    box.connect(boxAmp).connect(bus);
    box.start(voiceStart);
    box.stop(voiceStart + Math.min(1.1, duration + 0.35) + 0.6);
  });
}

function normalizeBuffer(buffer) {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
  }
  if (!Number.isFinite(peak) || peak <= 0) throw new Error('Render musik kosong');
  const scale = NORMALIZED_PEAK / peak;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) data[i] *= scale;
  }
  return buffer;
}

/**
 * Render loop lengkap sekali saja. Diekspor agar QA bisa menganalisis
 * buffer hasil render (peak, RMS, klik di batas loop) di headless browser.
 */
export async function renderAmbienceLoop(sampleRate = 44100) {
  const OfflineCtor = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineCtor) throw new Error('OfflineAudioContext tidak tersedia');
  // Render dengan offset pemanasan: ekor wrap-around dijadwalkan sebelum
  // titik loop tanpa memakai waktu negatif (tidak valid di AudioParam),
  // lalu segmen loop murninya dipotong dari hasil render.
  const offline = new OfflineCtor(2, Math.ceil((LOOP_SECONDS + RENDER_OFFSET) * sampleRate), sampleRate);

  // Bus bersama: lowpass lembut membuang sisa frekuensi kasar. Tanpa
  // noise, sawtooth, atau impulse reverb yang bisa berdesis.
  const busFilter = offline.createBiquadFilter();
  busFilter.type = 'lowpass';
  busFilter.frequency.value = 4200;
  busFilter.Q.value = 0.25;
  busFilter.connect(offline.destination);
  const bus = offline.createGain();
  bus.connect(busFilter);

  // Gema ruang sangat pelan dari feedback delay yang ikut ter-render
  // offline. Jalur basahnya di-lowpass agar tidak menambah desis.
  const delay = offline.createDelay(1);
  delay.delayTime.value = BEAT * 0.75;
  const feedback = offline.createGain();
  feedback.gain.value = 0.16;
  const delayFilter = offline.createBiquadFilter();
  delayFilter.type = 'lowpass';
  delayFilter.frequency.value = 1700;
  delayFilter.Q.value = 0.25;
  const wet = offline.createGain();
  wet.gain.value = 0.07;
  bus.connect(delay);
  delay.connect(delayFilter).connect(feedback).connect(delay);
  delayFilter.connect(wet).connect(busFilter);

  PROGRESSION.forEach((name, barIndex) => {
    const chord = CHORDS[name];
    const start = barIndex * BAR;
    // Waltz: bass piano di ketukan 1, akor lembut di ketukan 2 dan 3.
    piano(offline, bus, chord.bass, start, 0.16, 2.6, -0.08);
    [1, 2].forEach((beat) => {
      chord.notes.forEach((midi, i) => {
        piano(
          offline,
          bus,
          midi,
          start + beat * BEAT + i * 0.012,
          beat === 1 ? 0.042 : 0.036,
          1.9,
          [-0.22, -0.08, 0.08, 0.22][i % 4],
        );
      });
    });
    pad(offline, bus, chord.pad, start);
    if (barIndex % 2 === 1) {
      chord.notes.forEach((midi, i) => {
        harp(offline, bus, midi + 12, start + (0.5 + i * 0.5) * BEAT, i % 2 ? 0.28 : -0.28);
      });
    }
  });

  MELODY_PHRASES.forEach(([barIndex, notes]) => {
    notes.forEach(([beat, beats, midi]) => {
      flute(offline, bus, midi, barIndex * BAR + beat * BEAT, beats);
    });
  });

  const rendered = await offline.startRendering();
  const loopFrames = Math.round(LOOP_SECONDS * sampleRate);
  const offsetFrames = Math.round(RENDER_OFFSET * sampleRate);
  const loop = offline.createBuffer(2, loopFrames, sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    loop.copyToChannel(
      rendered.getChannelData(channel).subarray(offsetFrames, offsetFrames + loopFrames),
      channel,
    );
  }
  return normalizeBuffer(loop);
}

function handleContextState() {
  if (!ctx) return;
  if (ctx.state === 'closed') {
    ctx = null;
    masterGain = null;
    source = null;
    if (desiredOn) setDesiredOn(false);
    return;
  }
  // Android bisa men-suspend/interrupt context saat aplikasi berganti.
  // Coba lanjutkan hanya bila user memang sedang menghidupkan musik dan
  // tidak sedang jeda karena preview video.
  if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && desiredOn && !ducked && source) {
    ctx.resume().catch(() => { /* menunggu klik berikutnya */ });
  }
}

function ensureContext() {
  if (ctx && ctx.state !== 'closed') return ctx;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) throw new Error('AudioContext tidak tersedia');
  ctx = new AudioCtor();
  masterGain = ctx.createGain();
  masterGain.gain.value = 0;
  masterGain.connect(ctx.destination);
  ctx.addEventListener?.('statechange', handleContextState);
  return ctx;
}


// Cache hasil render di IndexedDB browser yang sama, supaya refresh
// tidak perlu generate ulang puluhan detik. localStorage tidak dipakai:
// kuotanya kecil dan hanya teks, PCM harus jadi base64 yang membengkak.
// Isi cache: PCM Int16 interleaved + sampleRate/channel/durasi/versi.
// Kegagalan IndexedDB (diblokir, penuh, mode privat) tidak pernah
// menggagalkan musik; render offline tetap jadi jalur cadangan.
function openCacheDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('IndexedDB tidak tersedia')); return; }
    const request = window.indexedDB.open(CACHE_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) {
        request.result.createObjectStore(CACHE_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB gagal dibuka'));
    request.onblocked = () => reject(new Error('IndexedDB terblokir'));
  });
}

function cacheRequest(mode, run) {
  return openCacheDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(CACHE_STORE, mode);
    const request = run(tx.objectStore(CACHE_STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB gagal'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error('Transaksi IndexedDB gagal')); };
  }));
}

async function loadCachedBuffer() {
  try {
    const record = await cacheRequest('readonly', (store) => store.get(CACHE_KEY));
    if (!record || record.version !== COMPOSITION_VERSION) return null;
    const { sampleRate, channels, frames, pcm } = record;
    if (!sampleRate || !channels || !frames || !(pcm instanceof ArrayBuffer)) return null;
    if (pcm.byteLength !== frames * channels * 2) return null;
    const int16 = new Int16Array(pcm);
    // Rekonstruksi dengan sampleRate tersimpan agar nada/tempo persis
    // seperti hasil render, berapa pun sample rate context pemutaran.
    const buffer = ensureContext().createBuffer(channels, frames, sampleRate);
    for (let channel = 0; channel < channels; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < frames; i += 1) data[i] = int16[i * channels + channel] / 32768;
    }
    return buffer;
  } catch {
    return null;
  }
}

async function saveCachedBuffer(buffer) {
  try {
    const channels = buffer.numberOfChannels;
    const frames = buffer.length;
    const int16 = new Int16Array(frames * channels);
    const channelData = [];
    for (let channel = 0; channel < channels; channel += 1) channelData.push(buffer.getChannelData(channel));
    for (let i = 0; i < frames; i += 1) {
      for (let channel = 0; channel < channels; channel += 1) {
        const value = Math.max(-1, Math.min(1, channelData[channel][i]));
        int16[i * channels + channel] = Math.round(value * 32767);
      }
    }
    await cacheRequest('readwrite', (store) => store.put({
      version: COMPOSITION_VERSION,
      sampleRate: buffer.sampleRate,
      channels,
      frames,
      duration: buffer.duration,
      pcm: int16.buffer,
    }, CACHE_KEY));
  } catch { /* cache gagal tidak boleh mengganggu pemutaran */ }
}

/** Info cache untuk QA/diagnostik: ukuran PCM tersimpan dan versinya. */
export async function ambienceCacheInfo() {
  try {
    const record = await cacheRequest('readonly', (store) => store.get(CACHE_KEY));
    if (!record) return null;
    return {
      version: record.version,
      sampleRate: record.sampleRate,
      channels: record.channels,
      duration: record.duration,
      bytes: record.pcm?.byteLength ?? 0,
    };
  } catch {
    return null;
  }
}

async function ensureBuffer() {
  if (bufferCache) return bufferCache;
  if (!renderPromise) {
    // 32 kHz cukup untuk musik yang di-lowpass 4,2 kHz dan membuat
    // render offline pertama jauh lebih ringan di HP Android.
    const sampleRate = Math.min(ensureContext().sampleRate || 44100, 32000);
    renderPromise = (async () => {
      const cached = await loadCachedBuffer();
      if (cached) {
        bufferCache = cached;
        return cached;
      }
      const buffer = await renderAmbienceLoop(sampleRate);
      bufferCache = buffer;
      // Simpan di latar belakang; pemutaran tidak menunggu tulis cache.
      saveCachedBuffer(buffer);
      return buffer;
    })()
      .finally(() => { renderPromise = null; });
  }
  return renderPromise;
}

function fadeMaster(target, timeConstant) {
  if (!ctx || !masterGain) return;
  masterGain.gain.setTargetAtTime(target, ctx.currentTime, timeConstant);
}

function stopSource() {
  playbackGeneration += 1;
  if (!source) return;
  const stopping = source;
  source = null;
  try { stopping.stop(ctx ? ctx.currentTime + 0.45 : 0); } catch { /* sudah berhenti */ }
}

async function startPlayback() {
  const generation = ++playbackGeneration;
  const buffer = await ensureBuffer();
  // User bisa mematikan musik atau membuka preview selama render berjalan.
  if (generation !== playbackGeneration || !desiredOn || ducked) return false;
  const context = ensureContext();
  if (context.state === 'suspended' || context.state === 'interrupted') {
    await context.resume();
  }
  if (generation !== playbackGeneration || !desiredOn || ducked) return false;
  if (source) return true;
  const nextSource = context.createBufferSource();
  nextSource.buffer = buffer;
  nextSource.loop = true;
  nextSource.connect(masterGain);
  nextSource.onended = () => {
    if (source === nextSource) source = null;
  };
  source = nextSource;
  masterGain.gain.setValueAtTime(0, context.currentTime);
  nextSource.start();
  fadeMaster(MASTER_GAIN, 0.35);
  return true;
}

function stopPlayback() {
  if (duckTimer) {
    clearTimeout(duckTimer);
    duckTimer = null;
  }
  fadeMaster(0, 0.08);
  stopSource();
}

/**
 * Hidup/matikan musik. Klik pertama merender loop offline (async),
 * klik berikutnya memakai buffer cache. Mengembalikan keadaan akhir;
 * kegagalan apa pun mengembalikan tombol ke mati, bukan crash diam-diam.
 */
export async function toggleLofi() {
  if (desiredOn) {
    setDesiredOn(false);
    stopPlayback();
    return false;
  }
  setDesiredOn(true);
  try {
    if (!ducked) await startPlayback();
    return desiredOn;
  } catch {
    setDesiredOn(false);
    stopPlayback();
    return false;
  }
}

export function lofiOn() {
  return desiredOn;
}

/** Jeda musik saat preview final diputar; lanjut lagi sesudahnya bila tadi hidup. */
export function duckLofi(duck) {
  const nextDucked = Boolean(duck);
  if (nextDucked === ducked) return;
  ducked = nextDucked;
  if (!desiredOn) return;
  if (ducked) {
    // Fade cepat lalu suspend agar posisi loop tidak hilang.
    fadeMaster(0, 0.06);
    if (duckTimer) clearTimeout(duckTimer);
    duckTimer = setTimeout(() => {
      duckTimer = null;
      if (ducked && ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
    }, 280);
    return;
  }
  if (duckTimer) {
    clearTimeout(duckTimer);
    duckTimer = null;
  }
  (async () => {
    try {
      if (source && ctx) {
        if (ctx.state === 'suspended' || ctx.state === 'interrupted') await ctx.resume();
        if (desiredOn && !ducked) fadeMaster(MASTER_GAIN, 0.25);
      } else if (desiredOn && !ducked) {
        await startPlayback();
      }
    } catch {
      setDesiredOn(false);
      stopPlayback();
    }
  })();
}
