import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SFX_DIR = path.join(ROOT, 'public', 'audio', 'sfx');
const MUSIC_DIR = path.join(ROOT, 'public', 'audio', 'music');

const SAMPLE_RATE = 48000;

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function clamp(v, lo = -1, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function trimLeadingSilence(samples, threshold = 0.0056) {
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) < threshold) {
    start++;
  }
  let end = samples.length - 1;
  while (end > start && Math.abs(samples[end]) < threshold) {
    end--;
  }
  return samples.slice(start, end + 1);
}

function normalizePeak(samples, peakTarget = 0.88) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  if (peak < 1e-6) return samples;
  const scale = peakTarget / peak;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = clamp(samples[i] * scale);
  }
  return out;
}

function encodeWavBuffer(samples, sampleRate = SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const int16 = Math.round(clamp(samples[i]) * 32767);
    buf.writeInt16LE(int16, 44 + i * 2);
  }
  return buf;
}

function writeMp3FromSamples(outPath, rawSamples, opts = {}) {
  const { trim = true, peak = 0.86, bitrate = '96k' } = opts;
  const trimmed = trim ? trimLeadingSilence(rawSamples) : rawSamples;
  const normalized = normalizePeak(trimmed, peak);
  const wavPath = outPath.replace(/\.mp3$/i, '.tmp.wav');

  fs.writeFileSync(wavPath, encodeWavBuffer(normalized));
  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        wavPath,
        '-c:a',
        'libmp3lame',
        '-ac',
        '1',
        '-ar',
        String(SAMPLE_RATE),
        '-b:a',
        bitrate,
        outPath,
      ],
      { stdio: 'pipe' }
    );
  } finally {
    if (fs.existsSync(wavPath)) {
      fs.unlinkSync(wavPath);
    }
  }
}

function makeBuf(durationSec) {
  return new Float32Array(Math.floor(SAMPLE_RATE * durationSec));
}

// Deterministic PRNG so generated audio files are reproducible
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addTone(buf, startSec, durSec, freqStart, freqEnd, amp, wave = 'sine') {
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const count = Math.floor(durSec * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const idx = startIdx + i;
    if (idx < 0 || idx >= buf.length) continue;
    const progress = i / Math.max(1, count - 1);
    const freq = freqStart + (freqEnd - freqStart) * progress;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;

    let sample = 0;
    if (wave === 'sine') sample = Math.sin(phase);
    else if (wave === 'triangle') sample = (2 / Math.PI) * Math.asin(Math.sin(phase));
    else if (wave === 'square') sample = Math.sin(phase) >= 0 ? 0.75 : -0.75;
    else if (wave === 'saw') {
      const cyc = (phase / (2 * Math.PI)) % 1;
      sample = 2 * cyc - 1;
    }

    const attack = Math.min(1, i / (SAMPLE_RATE * 0.004));
    const decay = Math.exp(-progress * 3.8);
    buf[idx] += sample * amp * attack * decay;
  }
}

function synthesizeKeyCorrect(variant) {
  // <= 48ms crisp mechanical click with instant impulse at t=0
  const durSec = 0.048;
  const buf = makeBuf(durSec);
  const rng = createRng(100 + variant * 37);
  const bodyFreq = 190 + variant * 28;
  const clickFreq = 2600 + variant * 340;
  let b0 = 0;
  let phaseBody = 0;
  let phaseClick = 0;

  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    b0 = 0.65 * b0 + 0.35 * white;

    const impulse = i < 16 ? (1 - i / 16) * 0.9 : 0;
    const transient = b0 * Math.exp(-t / 0.0035) * 0.7;

    phaseBody += (2 * Math.PI * (bodyFreq * Math.exp(-t * 28) + 65)) / SAMPLE_RATE;
    const thump = Math.sin(phaseBody) * Math.exp(-t / 0.011) * 0.55;

    phaseClick += (2 * Math.PI * clickFreq) / SAMPLE_RATE;
    const snap = Math.sin(phaseClick) * Math.exp(-t / 0.0045) * 0.32;

    buf[i] = impulse + transient + thump + snap;
  }
  return buf;
}

function synthesizeKeyWrong() {
  const buf = makeBuf(0.115);
  let phase = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const f = 155 - (i / buf.length) * 58;
    phase += (2 * Math.PI * f) / SAMPLE_RATE;
    const saw = 2 * ((phase / (2 * Math.PI)) % 1) - 1;
    const sub = Math.sin(phase * 0.5);
    const env = Math.exp(-t / 0.042);
    buf[i] = (saw * 0.55 + sub * 0.45) * env;
  }
  return buf;
}

function synthesizeComboTick() {
  const buf = makeBuf(0.055);
  addTone(buf, 0, 0.055, 880, 1080, 0.9, 'sine');
  addTone(buf, 0, 0.04, 1760, 1980, 0.35, 'triangle');
  return buf;
}

function synthesizeCountdownTick() {
  const buf = makeBuf(0.11);
  addTone(buf, 0, 0.1, 440, 540, 0.65, 'sine');
  addTone(buf, 0, 0.06, 880, 1080, 0.2, 'triangle');
  return buf;
}

function synthesizeCountdownGo() {
  const buf = makeBuf(0.34);
  addTone(buf, 0, 0.16, 523.25, 1046.5, 0.95, 'sine');
  addTone(buf, 0.03, 0.28, 1046.5, 1567.98, 0.8, 'triangle');
  addTone(buf, 0.02, 0.22, 1318.51, 2093.0, 0.45, 'sine');
  return buf;
}

function synthesizeTickLast5() {
  const buf = makeBuf(0.042);
  addTone(buf, 0, 0.032, 1320, 1100, 0.65, 'triangle');
  addTone(buf, 0, 0.015, 2800, 1800, 0.35, 'sine');
  return buf;
}

function synthesizeFinish() {
  const buf = makeBuf(0.32);
  addTone(buf, 0, 0.12, 783.99, 783.99, 0.65, 'triangle');
  addTone(buf, 0.07, 0.25, 1046.5, 1046.5, 0.8, 'sine');
  addTone(buf, 0.07, 0.25, 1567.98, 1567.98, 0.38, 'triangle');
  return buf;
}

function synthesizeEloUp() {
  const buf = makeBuf(0.26);
  addTone(buf, 0, 0.09, 987.77, 987.77, 0.75, 'triangle'); // B5
  addTone(buf, 0.075, 0.18, 1318.51, 1318.51, 0.85, 'sine'); // E6
  return buf;
}

function synthesizeEloDown() {
  const buf = makeBuf(0.24);
  addTone(buf, 0, 0.1, 392, 349.23, 0.75, 'triangle');
  addTone(buf, 0.08, 0.16, 311.13, 233.08, 0.7, 'saw');
  return buf;
}

function synthesizeRankUp() {
  const buf = makeBuf(0.68);
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, idx) => {
    const start = idx * 0.095;
    addTone(buf, start, 0.28, f, f, 0.65, 'triangle');
    addTone(buf, start, 0.25, f * 2, f * 2, 0.25, 'sine');
  });
  addTone(buf, 0.3, 0.38, 1318.5, 1318.5, 0.45, 'sine');
  return buf;
}

function synthesizeRankDown() {
  const buf = makeBuf(0.48);
  addTone(buf, 0, 0.46, 740, 220, 0.78, 'triangle');
  addTone(buf, 0, 0.46, 370, 110, 0.4, 'sine');
  return buf;
}

function synthesizeWinJingle() {
  // ~3.4s upbeat triumphant chiptune victory jingle
  const buf = makeBuf(3.4);
  const lead = [
    [0.0, 0.14, 523.25], // C5
    [0.14, 0.14, 659.25], // E5
    [0.28, 0.14, 783.99], // G5
    [0.42, 0.28, 1046.5], // C6
    [0.72, 0.14, 783.99], // G5
    [0.86, 0.46, 1046.5], // C6
    [1.36, 0.14, 587.33], // D5
    [1.50, 0.14, 783.99], // G5
    [1.64, 0.14, 987.77], // B5
    [1.78, 0.28, 1174.66], // D6
    [2.08, 0.14, 1046.5], // C6
    [2.22, 0.16, 1174.66], // D6
    [2.38, 0.95, 1318.51], // E6 finish hold
  ];
  for (const [s, d, f] of lead) {
    addTone(buf, s, d, f, f, 0.48, 'square');
    addTone(buf, s, d * 0.95, f * 0.5, f * 0.5, 0.35, 'triangle');
  }
  const bass = [
    [0.0, 0.35, 130.81],
    [0.42, 0.45, 164.81],
    [0.86, 0.45, 196.0],
    [1.36, 0.35, 146.83],
    [1.78, 0.42, 196.0],
    [2.38, 0.95, 261.63],
  ];
  for (const [s, d, f] of bass) {
    addTone(buf, s, d, f, f, 0.42, 'triangle');
  }
  // Shimmer chord tail
  addTone(buf, 2.38, 0.95, 1046.5, 1046.5, 0.3, 'sine');
  addTone(buf, 2.38, 0.95, 1567.98, 1567.98, 0.22, 'sine');
  return buf;
}

function synthesizeLoseJingle() {
  // ~2.4s playful comic sad trombone "wah wah wahhh"
  const buf = makeBuf(2.4);
  const steps = [
    { start: 0.0, dur: 0.4, f0: 293.66, f1: 280.0 },
    { start: 0.44, dur: 0.4, f0: 277.18, f1: 263.0 },
    { start: 0.88, dur: 0.4, f0: 261.63, f1: 248.0 },
    { start: 1.32, dur: 1.02, f0: 246.94, f1: 196.0 },
  ];
  for (const st of steps) {
    const startIdx = Math.floor(st.start * SAMPLE_RATE);
    const count = Math.floor(st.dur * SAMPLE_RATE);
    let phase = 0;
    for (let i = 0; i < count; i++) {
      const idx = startIdx + i;
      if (idx >= buf.length) break;
      const p = i / Math.max(1, count - 1);
      const vibrato = st.dur > 0.6 ? Math.sin(p * Math.PI * 14) * 5.5 : 0;
      const freq = st.f0 + (st.f1 - st.f0) * Math.pow(p, 1.3) + vibrato;
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;
      const tone = Math.sin(phase) * 0.65 + Math.sin(phase * 2) * 0.25 + Math.sin(phase * 3) * 0.1;
      const env = Math.min(1, i / (SAMPLE_RATE * 0.025)) * Math.exp(-p * 1.6);
      buf[idx] += tone * env * 0.82;
    }
  }
  return buf;
}

function synthesizePbJingle() {
  // ~2.0s sparkly celebratory arpeggio fanfare
  const buf = makeBuf(2.0);
  const arp = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
  arp.forEach((f, idx) => {
    const t = idx * 0.085;
    addTone(buf, t, 0.36, f, f, 0.45, 'sine');
    addTone(buf, t, 0.25, f * 1.5, f * 1.5, 0.16, 'triangle');
  });
  addTone(buf, 0.6, 1.3, 1046.5, 1046.5, 0.36, 'triangle');
  addTone(buf, 0.6, 1.3, 1318.51, 1318.51, 0.28, 'sine');
  addTone(buf, 0.6, 1.3, 1567.98, 1567.98, 0.28, 'sine');
  return buf;
}

function addLoopTone(buf, startSec, durSec, freq, amp, wave = 'sine') {
  const total = buf.length;
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const count = Math.floor(durSec * SAMPLE_RATE);
  let phase = 0;
  for (let i = 0; i < count; i++) {
    const idx = ((startIdx + i) % total + total) % total;
    const progress = i / Math.max(1, count - 1);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const raw =
      wave === 'triangle'
        ? (2 / Math.PI) * Math.asin(Math.sin(phase))
        : Math.sin(phase);
    const attack = Math.min(1, i / (SAMPLE_RATE * 0.018));
    const release = Math.min(1, (count - 1 - i) / (SAMPLE_RATE * 0.08));
    const env = attack * Math.min(1, release) * Math.exp(-progress * 1.4);
    buf[idx] += raw * amp * env;
  }
}

function addLoopShaker(buf, startSec, amp = 0.05) {
  const total = buf.length;
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  const count = Math.floor(0.032 * SAMPLE_RATE);
  const rng = createRng(startIdx + 901);
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < count; i++) {
    const idx = ((startIdx + i) % total + total) % total;
    const x = rng() * 2 - 1;
    hp = 0.85 * (hp + x - prev);
    prev = x;
    const env = Math.exp(-(i / SAMPLE_RATE) / 0.008);
    buf[idx] += hp * amp * env;
  }
}

function synthesizeLobbyMusic() {
  // Calm, upbeat 8-bar seamless loop at 120 BPM (exact 16.0s)
  const beat = 0.5;
  const bar = beat * 4; // 2.0s
  const bars = 8;
  const buf = makeBuf(bar * bars);

  // Progression over 8 bars: Cmaj9 -> Am9 -> Fmaj9 -> G6 (x2)
  const chords = [
    { root: 130.81, notes: [261.63, 329.63, 392.0, 493.88, 587.33] }, // Cmaj9
    { root: 110.0, notes: [220.0, 261.63, 329.63, 392.0, 493.88] },   // Am9
    { root: 174.61, notes: [261.63, 349.23, 440.0, 523.25, 659.25] }, // Fmaj9
    { root: 196.0, notes: [246.94, 293.66, 392.0, 493.88, 659.25] },  // G6
  ];

  // Bright, chill plucked kalimba/bell arpeggio patterns per chord
  const arpPattern = [0, 2, 4, 2, 1, 3, 4, 3];

  for (let b = 0; b < bars; b++) {
    const tBar = b * bar;
    const ch = chords[b % chords.length];

    // Warm electric-piano pad chord on bar downbeat + subtle syncopated lift on beat 3
    for (const f of ch.notes) {
      addLoopTone(buf, tBar, 1.35, f, 0.075, 'sine');
      addLoopTone(buf, tBar + beat * 2.5, 0.72, f, 0.045, 'sine');
    }

    // Warm rounded sub-bass groove
    addLoopTone(buf, tBar, 0.45, ch.root, 0.16, 'triangle');
    addLoopTone(buf, tBar + beat * 1.5, 0.35, ch.root, 0.11, 'triangle');
    addLoopTone(buf, tBar + beat * 2.5, 0.4, ch.root * 1.5, 0.09, 'sine');

    // Eighth-note light kalimba plucks + soft brushed offbeat pulse
    for (let step = 0; step < 8; step++) {
      const noteFreq = ch.notes[arpPattern[step]] * 2;
      const tStep = tBar + step * (beat * 0.5);
      addLoopTone(buf, tStep, 0.24, noteFreq, step % 2 === 0 ? 0.075 : 0.048, 'sine');
      if (step % 2 === 1) {
        addLoopShaker(buf, tStep, 0.042);
      }
    }
  }

  return buf;
}

function synthesizeCrowdCheer() {
  // Original procedural crowd cheer + bright stadium triumph fanfare (~2.4s)
  const durSec = 2.4;
  const buf = makeBuf(durSec);
  const rng = createRng(7741);
  let lp1 = 0;
  let lp2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const t = i / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    // Band-shaped crowd roar envelope
    lp1 = 0.84 * lp1 + 0.16 * white;
    lp2 = 0.94 * lp2 + 0.06 * lp1;
    const cheerBand = lp1 - lp2 * 0.65;
    const env =
      t < 0.12
        ? t / 0.12
        : t < 1.55
          ? 0.9 + 0.1 * Math.sin(2 * Math.PI * 3.5 * t)
          : Math.max(0, 1 - (t - 1.55) / 0.85);
    buf[i] += cheerBand * env * 0.58;
  }
  // Sparkling triumph chord on top of crowd applause
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    addTone(buf, idx * 0.075, 0.85, freq, freq, 0.22, 'triangle');
    addTone(buf, idx * 0.075 + 0.02, 0.7, freq * 2, freq * 2, 0.08, 'sine');
  });
  return buf;
}

function main() {
  ensureDir(SFX_DIR);
  ensureDir(MUSIC_DIR);

  const sfxTasks = [
    ['key_correct_1.mp3', synthesizeKeyCorrect(1), 0.86],
    ['key_correct_2.mp3', synthesizeKeyCorrect(2), 0.86],
    ['key_correct_3.mp3', synthesizeKeyCorrect(3), 0.86],
    ['key_wrong.mp3', synthesizeKeyWrong(), 0.86],
    ['combo_tick.mp3', synthesizeComboTick(), 0.86],
    ['countdown.mp3', synthesizeCountdownTick(), 0.68],
    ['countdown_go.mp3', synthesizeCountdownGo(), 0.94],
    ['tick_last5.mp3', synthesizeTickLast5(), 0.86],
    ['finish.mp3', synthesizeFinish(), 0.86],
    ['elo_up.mp3', synthesizeEloUp(), 0.86],
    ['elo_down.mp3', synthesizeEloDown(), 0.86],
    ['rank_up.mp3', synthesizeRankUp(), 0.86],
    ['rank_down.mp3', synthesizeRankDown(), 0.86],
    ['crowd_cheer.mp3', synthesizeCrowdCheer(), 0.88],
  ];

  for (const [filename, samples, peak] of sfxTasks) {
    writeMp3FromSamples(path.join(SFX_DIR, filename), samples, {
      trim: true,
      peak,
      bitrate: '96k',
    });
  }

  const musicTasks = [
    ['win.mp3', synthesizeWinJingle(), true, 0.86],
    ['lose.mp3', synthesizeLoseJingle(), true, 0.86],
    ['pb.mp3', synthesizePbJingle(), true, 0.86],
    ['lobby.mp3', synthesizeLobbyMusic(), false, 0.62],
  ];

  for (const [filename, samples, trim, peak] of musicTasks) {
    writeMp3FromSamples(path.join(MUSIC_DIR, filename), samples, {
      trim,
      peak,
      bitrate: '112k',
    });
  }

  console.log(`Generated ${sfxTasks.length} SFX and ${musicTasks.length} music tracks.`);
}

main();
