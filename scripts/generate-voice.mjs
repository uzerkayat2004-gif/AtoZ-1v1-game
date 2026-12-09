import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CHARACTER_CONFIGS, getAllCharacterScriptLines } from './voice-scripts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VOICE_ROOT = path.join(ROOT, 'public', 'audio', 'voice');
const CAST_ROOT = path.join(VOICE_ROOT, 'cast');
const CACHE_ROOT = path.join(os.tmpdir(), 'atoz-voice-cache-v15');
const TRIMMED_CACHE_ROOT = path.join(os.tmpdir(), 'atoz-voice-cache-v16-trimmed');
const V17_HASH_CACHE_ROOT = path.join(os.tmpdir(), 'atoz-voice-cache-v17-hashed');

const SPRITE_SAMPLE_RATE = 24000;
const PAD_MS = 160;
const PAD_SAMPLES = Math.round((SPRITE_SAMPLE_RATE * PAD_MS) / 1000);
const CONCURRENCY = 6;
const MAX_LEAD_SILENCE_MS = 10;

function readDotEnvKey(envPath, varName) {
  if (!fs.existsSync(envPath)) return '';
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === varName) {
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      return val.trim();
    }
  }
  return '';
}

function getEnvOrDotEnv(varName) {
  const fromEnv = process.env[varName]?.trim();
  if (fromEnv) return fromEnv;
  const fromLocal = readDotEnvKey(path.join(ROOT, '.env'), varName);
  if (fromLocal) return fromLocal;
  return readDotEnvKey(path.join(os.homedir(), '.env'), varName);
}

async function resolveDeepgramCatalog(apiKey) {
  const v2Res = await fetch('https://api.deepgram.com/v2/models', {
    headers: { Authorization: `Token ${apiKey}` },
  });
  if (v2Res.ok) {
    const json = await v2Res.json();
    const tts = Array.isArray(json.tts) ? json.tts : [];
    const available = new Set(tts.map((m) => m.canonical_name));
    if (available.size > 0) {
      return { version: 'v2', endpoint: 'https://api.deepgram.com/v2/speak', available };
    }
  }
  throw new Error(`Failed to fetch Deepgram v2 Flux TTS catalog (status ${v2Res.status})`);
}

/**
 * Strictly trims leading and trailing silence below -45 dB down to <= 10ms at the start,
 * applies optional character DSP, and normalizes loudness to -16 LUFS.
 */
function normalizeToPcm24k(rawWavBuffer, outPcmPath, dspFilter) {
  const tmpIn = outPcmPath + '.in.wav';
  fs.mkdirSync(path.dirname(outPcmPath), { recursive: true });
  fs.writeFileSync(tmpIn, rawWavBuffer);

  const filterParts = [
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB',
    'areverse',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB',
    'areverse',
  ];
  if (dspFilter) {
    filterParts.push(dspFilter);
  }
  filterParts.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  filterParts.push(
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB',
    'areverse',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB',
    'areverse'
  );

  try {
    execFileSync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        tmpIn,
        '-af',
        filterParts.join(','),
        '-f',
        's16le',
        '-acodec',
        'pcm_s16le',
        '-ac',
        '1',
        '-ar',
        String(SPRITE_SAMPLE_RATE),
        outPcmPath,
      ],
      { stdio: 'pipe' }
    );
  } finally {
    if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn);
  }
}

/**
 * Fast PCM trim pass on already-normalized v15 cache files so leading/trailing silence
 * is guaranteed <= 10ms (threshold -45 dB = ~184 int16 amplitude) without re-billing TTS.
 */
function strictTrimPcmFile(inPcmPath, outPcmPath) {
  fs.mkdirSync(path.dirname(outPcmPath), { recursive: true });
  const raw = fs.readFileSync(inPcmPath);
  const totalSamples = Math.floor(raw.length / 2);
  // -45 dB of 32767 is ~184
  const thresh = 184;
  let start = 0;
  while (start < totalSamples && Math.abs(raw.readInt16LE(start * 2)) < thresh) {
    start++;
  }
  let end = totalSamples - 1;
  while (end > start && Math.abs(raw.readInt16LE(end * 2)) < thresh) {
    end--;
  }
  // Keep at most 4ms (~96 samples) pre-roll (< 10ms) and 8ms tail for click-free edge
  const preRoll = Math.min(start, Math.round((SPRITE_SAMPLE_RATE * 4) / 1000));
  const postRoll = Math.min(totalSamples - 1 - end, Math.round((SPRITE_SAMPLE_RATE * 8) / 1000));
  const sliceStart = Math.max(0, start - preRoll);
  const sliceEnd = Math.min(totalSamples, end + 1 + postRoll);
  if (sliceEnd <= sliceStart + 200) {
    fs.copyFileSync(inPcmPath, outPcmPath);
    return;
  }
  const outBuf = Buffer.from(raw.subarray(sliceStart * 2, sliceEnd * 2));
  // Tiny 3ms linear fade-in/out to prevent clicks while preserving <= 10ms attack
  const fadeSamples = Math.min(Math.round((SPRITE_SAMPLE_RATE * 3) / 1000), Math.floor(outBuf.length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const g = i / Math.max(1, fadeSamples);
    outBuf.writeInt16LE(Math.round(outBuf.readInt16LE(i * 2) * g), i * 2);
    const tailIdx = (outBuf.length / 2 - 1 - i) * 2;
    outBuf.writeInt16LE(Math.round(outBuf.readInt16LE(tailIdx) * g), tailIdx);
  }
  fs.writeFileSync(outPcmPath, outBuf);
}

async function synthesizeClipToPcm({ apiKey, endpoint, model, speed, dspFilter, text, outPcmPath }) {
  const url = `${endpoint}?model=${encodeURIComponent(model)}&encoding=linear16&sample_rate=48000&speed=${speed}`;
  let res;
  let lastErr = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text }),
    });
    if (res.ok) break;
    lastErr = await res.text();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    throw new Error(`Deepgram v2 speak failed (${res?.status ?? 0}, ${model}): ${lastErr.slice(0, 240)}`);
  }
  const wavBuf = Buffer.from(await res.arrayBuffer());
  normalizeToPcm24k(wavBuf, outPcmPath, dspFilter);
}

function encodeSpriteMp3(concatPcmPath, outMp3Path) {
  fs.mkdirSync(path.dirname(outMp3Path), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      String(SPRITE_SAMPLE_RATE),
      '-ac',
      '1',
      '-i',
      concatPcmPath,
      '-c:a',
      'libmp3lame',
      '-ac',
      '1',
      '-ar',
      '22050',
      '-b:a',
      '40k',
      outMp3Path,
    ],
    { stdio: 'pipe' }
  );
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

function removeLegacyVoiceFolders() {
  if (!fs.existsSync(VOICE_ROOT)) return;
  for (const name of fs.readdirSync(VOICE_ROOT)) {
    if (name === 'cast' || name === 'manifest.json') continue;
    fs.rmSync(path.join(VOICE_ROOT, name), { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const forceRegen = args.includes('--force');

  const apiKey = getEnvOrDotEnv('DEEPGRAM_API_KEY');
  if (!apiKey) {
    console.error('DEEPGRAM_API_KEY missing in env or .env');
    process.exit(1);
  }

  const catalog = await resolveDeepgramCatalog(apiKey);
  console.log(
    `Using Deepgram ${catalog.version.toUpperCase()} Flux TTS (${catalog.available.size} catalog voices)`
  );

  for (const cfg of CHARACTER_CONFIGS) {
    if (!catalog.available.has(cfg.model)) {
      throw new Error(`Model ${cfg.model} for ${cfg.name} not found in Deepgram v2 catalog`);
    }
  }

  const allScripts = getAllCharacterScriptLines();
  const tasks = [];
  const HASHED_V17_CATEGORIES = new Set([
    'hype_tug_win',
    'roast_tug_lose',
    'hype_steal',
    'roast_steal',
  ]);
  for (const cfg of CHARACTER_CONFIGS) {
    const bank = allScripts[cfg.id] || {};
    for (const [category, lines] of Object.entries(bank)) {
      lines.forEach((rawLine, idx) => {
        const lineNum = idx + 1;
        const caption = typeof rawLine === 'string' ? rawLine : rawLine.text;
        const explicitId = typeof rawLine === 'string' ? null : rawLine.id;
        const id = explicitId ? `${cfg.id}:${explicitId}` : `${cfg.id}:${category}:${lineNum}`;
        const mustHash =
          category.startsWith('explain_') ||
          category.startsWith('friend_') ||
          HASHED_V17_CATEGORIES.has(category);
        const textHash = crypto
          .createHash('sha1')
          .update(`${cfg.model}|${cfg.speed}|${cfg.dspFilter}|${caption}`)
          .digest('hex')
          .slice(0, 12);
        const rawPcmPath = mustHash
          ? path.join(V17_HASH_CACHE_ROOT, 'raw', cfg.id, `${category}__${lineNum}__${textHash}.pcm`)
          : path.join(CACHE_ROOT, cfg.id, `${category}__${lineNum}.pcm`);
        const pcmPath = mustHash
          ? path.join(V17_HASH_CACHE_ROOT, 'trim', cfg.id, `${category}__${lineNum}__${textHash}.pcm`)
          : path.join(TRIMMED_CACHE_ROOT, cfg.id, `${category}__${lineNum}.pcm`);
        tasks.push({ cfg, category, lineNum, id, explicitId, caption, rawPcmPath, pcmPath });
      });
    }
  }

  console.log(
    `Total lines across ${CHARACTER_CONFIGS.length} characters: ${tasks.length} (strict <= ${MAX_LEAD_SILENCE_MS}ms trim)`
  );
  let synthesized = 0;
  let cached = 0;

  await runPool(tasks, CONCURRENCY, async (task) => {
    if (!forceRegen && fs.existsSync(task.pcmPath) && fs.statSync(task.pcmPath).size > 1500) {
      cached++;
      return;
    }
    if (!forceRegen && fs.existsSync(task.rawPcmPath) && fs.statSync(task.rawPcmPath).size > 1500) {
      strictTrimPcmFile(task.rawPcmPath, task.pcmPath);
      cached++;
      return;
    }
    await synthesizeClipToPcm({
      apiKey,
      endpoint: catalog.endpoint,
      model: task.cfg.model,
      speed: task.cfg.speed,
      dspFilter: task.cfg.dspFilter,
      text: task.caption,
      outPcmPath: task.rawPcmPath,
    });
    strictTrimPcmFile(task.rawPcmPath, task.pcmPath);
    synthesized++;
    if (synthesized % 25 === 0 || synthesized === 1) {
      console.log(`  Synthesized ${synthesized} (trimmed/cached ${cached}) / ${tasks.length}...`);
    }
  });

  console.log(`Synthesis complete: ${synthesized} newly generated, ${cached} from cache.`);

  // Pack 1 audio sprite MP3 per character with exact PCM millisecond offsets
  fs.mkdirSync(CAST_ROOT, { recursive: true });
  const padBuf = Buffer.alloc(PAD_SAMPLES * 2); // 16-bit mono silence
  const manifestEntries = [];

  for (const cfg of CHARACTER_CONFIGS) {
    const charTasks = tasks.filter((t) => t.cfg.id === cfg.id);
    const chunks = [];
    let offsetSamples = 0;

    // Leading silence guard
    chunks.push(padBuf);
    offsetSamples += PAD_SAMPLES;

    const relFile = `audio/voice/cast/${cfg.id}.mp3`;
    for (const t of charTasks) {
      const pcm = fs.readFileSync(t.pcmPath);
      const samples = Math.floor(pcm.length / 2);
      const startMs = Math.round((offsetSamples / SPRITE_SAMPLE_RATE) * 1000);
      const durationMs = Math.max(150, Math.round((samples / SPRITE_SAMPLE_RATE) * 1000));

      chunks.push(pcm);
      offsetSamples += samples;

      chunks.push(padBuf);
      offsetSamples += PAD_SAMPLES;

      manifestEntries.push({
        id: t.id,
        ...(t.explicitId ? { tauntId: t.explicitId } : {}),
        characterId: cfg.id,
        characterName: cfg.name,
        category: t.category,
        file: relFile,
        startMs,
        durationMs,
        caption: t.caption,
        model: cfg.model,
        gender: cfg.gender,
        speed: cfg.speed,
        available: true,
      });
    }

    const concatPcmPath = path.join(CACHE_ROOT, `${cfg.id}.concat.pcm`);
    fs.writeFileSync(concatPcmPath, Buffer.concat(chunks));
    const outMp3Path = path.join(CAST_ROOT, `${cfg.id}.mp3`);
    encodeSpriteMp3(concatPcmPath, outMp3Path);
    fs.unlinkSync(concatPcmPath);
    const sizeKb = (fs.statSync(outMp3Path).size / 1024).toFixed(1);
    console.log(`Packed sprite ${relFile} (${charTasks.length} lines, ${sizeKb} KB)`);
  }

  removeLegacyVoiceFolders();

  const manifest = {
    version: 2,
    provider: 'deepgram-flux-tts-v2',
    cast: CHARACTER_CONFIGS.map((c) => ({
      id: c.id,
      name: c.name,
      gender: c.gender,
      archetype: c.archetype,
      role: c.role,
      model: c.model,
      file: `audio/voice/cast/${c.id}.mp3`,
    })),
    entries: manifestEntries,
  };

  fs.writeFileSync(path.join(VOICE_ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(
    `Wrote manifest.json: ${manifestEntries.length} lines packed across ${CHARACTER_CONFIGS.length} character sprites.`
  );
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
