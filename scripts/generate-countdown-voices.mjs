/**
 * Build-time generator for 9 additional ElevenLabs countdown voices (5..1 + GO!),
 * packed alongside the primary Announcer ('announcer' / Adam in manifest.json)
 * to provide 10 distinct rotating countdown actors across races.
 *
 * Usage:
 *   node scripts/generate-countdown-voices.mjs [--force]
 *
 * Reads ELEVENLABS_API_KEY from D:/atoz-desktop/.env or process.env.
 * Caches raw clips outside git in the artifact scratch dir.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const RAW_CACHE_DIR =
  'C:/Users/Asus/.gemini/antigravity/brain/982a9491-eb1c-45b2-aa66-177e96724e71/scratch/countdown-raw';
const WORK_WAV_DIR = path.join(RAW_CACHE_DIR, '_wav');
const OUT_SPRITE_REL = 'audio/voice/countdown_cast.mp3';
const OUT_SPRITE_PATH = path.join(ROOT, 'public', OUT_SPRITE_REL);
const OUT_MANIFEST_PATH = path.join(ROOT, 'public', 'audio', 'voice', 'countdown-manifest.json');

const VOICE_LUFS = -16;
const GAP_MS = 180;
const LEAD_PAD_MS = 160;
const ENV_PATHS = [
  path.join(ROOT, '.env'),
  'D:/atoz-desktop/.env',
];

const COUNTDOWN_ACTORS = [
  {
    id: 'cd_sarah',
    name: 'Sarah',
    roleTitle: 'Arena Starter',
    gender: 'female',
    accent: 'American',
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    voiceName: 'Sarah - Mature, Reassuring, Confident',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.45, similarity_boost: 0.80, style: 0.45, use_speaker_boost: true },
  },
  {
    id: 'cd_harry',
    name: 'Harry',
    roleTitle: 'Warrior Starter',
    gender: 'male',
    accent: 'American',
    voiceId: 'SOYHLrjzK2X1ezoPC6cr',
    voiceName: 'Harry - Fierce Warrior',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.40, similarity_boost: 0.82, style: 0.55, use_speaker_boost: true },
  },
  {
    id: 'cd_bella',
    name: 'Bella',
    roleTitle: 'Sprint Host',
    gender: 'female',
    accent: 'American',
    voiceId: 'hpp4J3VqNfWAUOO0d1Us',
    voiceName: 'Bella - Professional, Bright, Warm',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.44, similarity_boost: 0.80, style: 0.45, use_speaker_boost: true },
  },
  {
    id: 'cd_george',
    name: 'George',
    roleTitle: 'Classic Referee',
    gender: 'male',
    accent: 'British',
    voiceId: 'JBFqnCBsd6RMkjVDRZzb',
    voiceName: 'George - Warm, Captivating Storyteller',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.48, similarity_boost: 0.80, style: 0.40, use_speaker_boost: true },
  },
  {
    id: 'cd_lily',
    name: 'Lily',
    roleTitle: 'Spotlight MC',
    gender: 'female',
    accent: 'British',
    voiceId: 'pFZP5JQG7iQjIQuC4Bku',
    voiceName: 'Lily - Velvety Actress',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.45, similarity_boost: 0.80, style: 0.45, use_speaker_boost: true },
  },
  {
    id: 'cd_liam',
    name: 'Liam',
    roleTitle: 'Turbo Hype',
    gender: 'male',
    accent: 'American',
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ',
    voiceName: 'Liam - Energetic, Social Media Creator',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.36, similarity_boost: 0.80, style: 0.52, use_speaker_boost: true },
  },
  {
    id: 'cd_matilda',
    name: 'Matilda',
    roleTitle: 'Pro Marshal',
    gender: 'female',
    accent: 'American',
    voiceId: 'XrExE9yKIg1WjnnlVkGX',
    voiceName: 'Matilda - Knowledgable, Professional',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.48, similarity_boost: 0.80, style: 0.40, use_speaker_boost: true },
  },
  {
    id: 'cd_daniel',
    name: 'Daniel',
    roleTitle: 'Grand Prix Caller',
    gender: 'male',
    accent: 'British',
    voiceId: 'onwK4e9ZLuTAKqWW03F9',
    voiceName: 'Daniel - Steady Broadcaster',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.50, similarity_boost: 0.82, style: 0.40, use_speaker_boost: true },
  },
  {
    id: 'cd_river',
    name: 'River',
    roleTitle: 'Chill Starter',
    gender: 'neutral',
    accent: 'American',
    voiceId: 'SAz9YHcvj6GT2YYXdXww',
    voiceName: 'River - Relaxed, Neutral, Informative',
    modelId: 'eleven_multilingual_v2',
    settings: { stability: 0.46, similarity_boost: 0.80, style: 0.42, use_speaker_boost: true },
  },
];

const COUNTDOWN_TOKENS = [
  { category: 'countdown_5', text: 'Five!' },
  { category: 'countdown_4', text: 'Four!' },
  { category: 'countdown_3', text: 'Three!' },
  { category: 'countdown_2', text: 'Two!' },
  { category: 'countdown_1', text: 'One!' },
  { category: 'countdown_go', text: 'GO!' },
];

function loadApiKey() {
  if (process.env.ELEVENLABS_API_KEY?.trim()) {
    return process.env.ELEVENLABS_API_KEY.trim();
  }
  for (const envPath of ENV_PATHS) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    const match = raw.match(/^ELEVENLABS_API_KEY\s*=\s*(.+)$/m);
    if (match?.[1]?.trim()) {
      return match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  throw new Error('ELEVENLABS_API_KEY not found in env or .env files.');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function generateTtsClip(apiKey, actor, text, rawPath) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${actor.voiceId}?output_format=mp3_44100_128`;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text,
        model_id: actor.modelId,
        voice_settings: actor.settings,
      }),
    });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) {
        throw new Error(`Tiny TTS response (${buf.length} bytes) for ${actor.id}:${text}`);
      }
      fs.writeFileSync(rawPath, buf);
      return;
    }
    const errText = await res.text().catch(() => '');
    if (res.status === 429 || res.status >= 500) {
      const waitMs = Math.min(20_000, 1500 * attempt);
      console.warn(`[retry] ${actor.id} "${text}" HTTP ${res.status}, waiting ${waitMs}ms...`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`TTS HTTP ${res.status} for ${actor.id} "${text}": ${errText.slice(0, 200)}`);
  }
  throw new Error(`TTS exhausted retries for ${actor.id} "${text}"`);
}

function normalizeToWav(rawPath, wavPath) {
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      rawPath,
      '-af',
      `silenceremove=start_periods=1:start_duration=0:start_threshold=-65dB,loudnorm=I=${VOICE_LUFS}:TP=-1.5:LRA=11`,
      '-ar',
      '44100',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      wavPath,
    ],
    { stdio: 'pipe' }
  );
}

function createSilenceWav(outPath, durationMs) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=mono',
      '-t',
      (durationMs / 1000).toFixed(3),
      '-c:a',
      'pcm_s16le',
      outPath,
    ],
    { stdio: 'pipe' }
  );
}

function probeDurationMs(wavPath) {
  const buf = fs.readFileSync(wavPath);
  if (
    buf.length >= 44 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WAVE'
  ) {
    let offset = 12;
    let byteRate = 0;
    let dataBytes = 0;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'fmt ' && offset + 8 + 12 <= buf.length) {
        byteRate = buf.readUInt32LE(offset + 16);
      } else if (chunkId === 'data') {
        dataBytes = chunkSize;
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    if (byteRate > 0 && dataBytes > 0) {
      return Math.round((dataBytes / byteRate) * 1000);
    }
  }
  return 0;
}

async function getRemainingCredits(apiKey) {
  const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
    headers: { 'xi-api-key': apiKey },
  });
  if (!res.ok) return null;
  const d = await res.json();
  return {
    tier: d.tier,
    used: d.character_count ?? 0,
    limit: d.character_limit ?? 0,
    remaining: (d.character_limit ?? 0) - (d.character_count ?? 0),
  };
}

async function main() {
  const force = process.argv.includes('--force');
  const apiKey = loadApiKey();

  fs.mkdirSync(RAW_CACHE_DIR, { recursive: true });
  fs.mkdirSync(WORK_WAV_DIR, { recursive: true });

  const subBefore = await getRemainingCredits(apiKey);
  if (subBefore) {
    console.log(
      `ElevenLabs plan=${subBefore.tier}, credits remaining=${subBefore.remaining} (used=${subBefore.used}/${subBefore.limit})`
    );
  }

  let generatedCount = 0;
  let cachedCount = 0;
  const clips = [];

  for (const actor of COUNTDOWN_ACTORS) {
    for (const token of COUNTDOWN_TOKENS) {
      const id = `${actor.id}:${token.category}:1`;
      const rawPath = path.join(RAW_CACHE_DIR, `${actor.id}_${token.category}.mp3`);
      const wavPath = path.join(WORK_WAV_DIR, `${actor.id}_${token.category}.wav`);
      if (!force && fs.existsSync(rawPath) && fs.statSync(rawPath).size > 1000) {
        cachedCount++;
      } else {
        await generateTtsClip(apiKey, actor, token.text, rawPath);
        generatedCount++;
        console.log(`[generated] ${id} ("${token.text}")`);
      }
      normalizeToWav(rawPath, wavPath);
      const durationMs = probeDurationMs(wavPath);
      if (durationMs <= 50) {
        throw new Error(`Invalid normalized duration (${durationMs}ms) for ${id}`);
      }
      clips.push({
        id,
        characterId: actor.id,
        characterName: actor.name,
        category: token.category,
        text: token.text,
        wavPath,
        durationMs,
      });
    }
  }

  const leadWav = path.join(WORK_WAV_DIR, '_lead.wav');
  const gapWav = path.join(WORK_WAV_DIR, '_gap.wav');
  createSilenceWav(leadWav, LEAD_PAD_MS);
  createSilenceWav(gapWav, GAP_MS);

  const concatLines = [`file '${leadWav.replace(/\\/g, '/')}'`];
  let cursorMs = LEAD_PAD_MS;
  const entries = [];

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    if (i > 0) {
      concatLines.push(`file '${gapWav.replace(/\\/g, '/')}'`);
      cursorMs += GAP_MS;
    }
    concatLines.push(`file '${clip.wavPath.replace(/\\/g, '/')}'`);
    entries.push({
      id: clip.id,
      characterId: clip.characterId,
      characterName: clip.characterName,
      category: clip.category,
      file: OUT_SPRITE_REL,
      startMs: cursorMs,
      durationMs: clip.durationMs,
      text: clip.text,
    });
    cursorMs += clip.durationMs;
  }

  const concatListPath = path.join(WORK_WAV_DIR, 'countdown_concat.txt');
  fs.writeFileSync(concatListPath, concatLines.join('\n'));
  fs.mkdirSync(path.dirname(OUT_SPRITE_PATH), { recursive: true });

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      concatListPath,
      '-ar',
      '44100',
      '-ac',
      '1',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '64k',
      OUT_SPRITE_PATH,
    ],
    { stdio: 'pipe' }
  );

  // Verify MP3 decodes cleanly
  execFileSync('ffmpeg', ['-v', 'error', '-i', OUT_SPRITE_PATH, '-f', 'null', '-'], {
    stdio: 'pipe',
  });

  const manifest = {
    version: 1,
    lufs: VOICE_LUFS,
    file: OUT_SPRITE_REL,
    cast: COUNTDOWN_ACTORS.map((actor) => ({
      id: actor.id,
      name: actor.name,
      roleTitle: actor.roleTitle,
      gender: actor.gender,
      accent: actor.accent,
      voiceId: actor.voiceId,
      voiceName: actor.voiceName,
      spriteFile: OUT_SPRITE_REL,
    })),
    entries,
  };
  fs.writeFileSync(OUT_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  const spriteBytes = fs.statSync(OUT_SPRITE_PATH).size;
  const subAfter = await getRemainingCredits(apiKey);
  console.log(
    `Packed ${entries.length} clips (${COUNTDOWN_ACTORS.length} actors) into ${OUT_SPRITE_REL} (${(spriteBytes / 1024).toFixed(1)} KB).`
  );
  console.log(`API clips generated=${generatedCount}, cached=${cachedCount}.`);
  if (subBefore && subAfter) {
    console.log(
      `Credits used=${subBefore.remaining - subAfter.remaining}, remaining=${subAfter.remaining}.`
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
