export type PlayableMusicTrackId =
  | 'chill-lofi'
  | 'synthwave-drive'
  | 'arcade-chiptune'
  | 'focus-ambient'
  | 'battle-mode'
  | 'lobby';

export type MusicTrackId = PlayableMusicTrackId | 'off';

export type MusicTrackSpec = {
  id: PlayableMusicTrackId;
  name: string;
  mood: string;
  description: string;
  file: string;
  durationSec: number;
  bpm: number;
  author: string;
  license: 'CC0 1.0' | 'ElevenLabs Commercial';
};

export const DEFAULT_MUSIC_TRACK_ID: PlayableMusicTrackId = 'chill-lofi';
export const BATTLE_MUSIC_TRACK_ID: PlayableMusicTrackId = 'battle-mode';

export const MUSIC_TRACKS: readonly MusicTrackSpec[] = [
  {
    id: 'chill-lofi',
    name: 'Chill Lo-fi',
    mood: 'Warm · Mellow',
    description: 'Mellow electric keys and dusty soft groove.',
    file: 'audio/music/chill-lofi.mp3',
    durationSec: 30,
    bpm: 78,
    author: 'ElevenLabs Music (AtoZ 1v1)',
    license: 'ElevenLabs Commercial',
  },
  {
    id: 'synthwave-drive',
    name: 'Synthwave Drive',
    mood: 'Neon · Driving',
    description: 'Retro analog basslines and shimmering night pads.',
    file: 'audio/music/synthwave-drive.mp3',
    durationSec: 68.57,
    bpm: 112,
    author: 'uzerkayat2004-gif (AtoZ 1v1)',
    license: 'CC0 1.0',
  },
  {
    id: 'arcade-chiptune',
    name: 'Arcade Chiptune',
    mood: '8-Bit · Upbeat',
    description: 'Bouncy retro square-wave lead and arcade arps.',
    file: 'audio/music/arcade-chiptune.mp3',
    durationSec: 65.45,
    bpm: 132,
    author: 'uzerkayat2004-gif (AtoZ 1v1)',
    license: 'CC0 1.0',
  },
  {
    id: 'focus-ambient',
    name: 'Focus Ambient',
    mood: 'Calm · Minimal',
    description: 'Soft harmonic chimes and distraction-free warm pad.',
    file: 'audio/music/focus-ambient.mp3',
    durationSec: 66.67,
    bpm: 72,
    author: 'uzerkayat2004-gif (AtoZ 1v1)',
    license: 'CC0 1.0',
  },
  {
    id: 'battle-mode',
    name: 'Battle Mode',
    mood: 'High Energy · Intense',
    description: 'Fast octave synth pulse built for high-stakes races.',
    file: 'audio/music/battle-mode.mp3',
    durationSec: 30,
    bpm: 142,
    author: 'ElevenLabs Music (AtoZ 1v1)',
    license: 'ElevenLabs Commercial',
  },
  {
    id: 'lobby',
    name: 'Classic Lounge',
    mood: 'Sleek · Original',
    description: 'Smooth Rhodes lounge chords with a steady pocket.',
    file: 'audio/music/lobby.mp3',
    durationSec: 62.4,
    bpm: 100,
    author: 'uzerkayat2004-gif (AtoZ 1v1)',
    license: 'CC0 1.0',
  },
] as const;

const TRACK_MAP = new Map<string, MusicTrackSpec>(MUSIC_TRACKS.map((t) => [t.id, t]));

export function isPlayableMusicTrackId(value: unknown): value is PlayableMusicTrackId {
  return typeof value === 'string' && TRACK_MAP.has(value);
}

export function isValidMusicTrackId(value: unknown): value is MusicTrackId {
  return value === 'off' || isPlayableMusicTrackId(value);
}

export function getMusicTrackSpec(id: string | null | undefined): MusicTrackSpec | null {
  if (!id) return null;
  return TRACK_MAP.get(id) ?? null;
}

export function formatTrackDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}
