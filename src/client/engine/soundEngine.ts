import {
  clampAudioOffsetMs,
  computeCountdownSchedule,
  computeResultAudioSchedule,
  DEFAULT_COUNTDOWN_LEAD_IN_SEC,
  resolveOutputLatencySec,
  VOICE_CANCEL_FADE_SEC,
  VOICE_DUCK_GAIN_MULTIPLIER,
  type CountdownSchedule,
} from '../../shared/audioScheduler';
import { getFeatureExplainerById } from '../../shared/featureExplainers';
import {
  BATTLE_MUSIC_TRACK_ID,
  DEFAULT_MUSIC_TRACK_ID,
  getMusicTrackSpec,
  isPlayableMusicTrackId,
  isValidMusicTrackId,
  type MusicTrackId,
  type PlayableMusicTrackId,
} from '../../shared/musicTracks';
import { getRuleById } from '../../shared/rules';
import { isLossVoiceCategory } from '../../shared/lossVoiceCategories';
import type { AudioProfile, GameSettings, TierName } from '../../shared/types';
import { isSkippedLegacyVoiceId } from '../../shared/voiceSkipList';
import {
  DAILY_ANNOUNCER_IDS,
  TO_RECORD_VOICE_CATEGORIES,
  getDailyAnnouncerForDay,
  resolveRoundResultVoiceCategory,
  type DailyAnnouncerId,
  type VoiceCategory,
  type VoiceCharacterId,
} from '../../shared/voices';

export type { VoiceCategory };

export type VoiceManifestEntry = {
  id?: string | undefined;
  tauntId?: string | undefined;
  characterId?: VoiceCharacterId | undefined;
  characterName?: string | undefined;
  category: VoiceCategory;
  file: string;
  startMs?: number | undefined;
  caption: string;
  model?: string | undefined;
  gender?: string | undefined;
  speed?: number | undefined;
  durationMs?: number | undefined;
  available?: boolean | undefined;
};

export type ActiveVoiceCaption = {
  id: number;
  category: VoiceCategory;
  caption: string;
  customNote?: string | undefined;
  characterName?: string | undefined;
  skippable?: boolean | undefined;
};

export type ResultVoiceParams = {
  promotedTier?: TierName | undefined;
  demoted?: boolean | undefined;
  tookRank1?: boolean | undefined;
  enteredTop5?: boolean | undefined;
  isNewPb?: boolean | undefined;
  wonDuel?: boolean | undefined;
  matchWon?: boolean | undefined;
  matchLost?: boolean | undefined;
  wonTug?: boolean | undefined;
  lostTug?: boolean | undefined;
  wonSteal?: boolean | undefined;
  lostSteal?: boolean | undefined;
  soloFailed?: boolean | undefined;
  lostToBot?: boolean | undefined;
  lostToHuman?: boolean | undefined;
  closeLoss?: boolean | undefined;
  suddenDeathDied?: boolean | undefined;
  beatBoss?: boolean | undefined;
  lostToBoss?: boolean | undefined;
  beatGremlin?: boolean | undefined;
  lostToGremlin?: boolean | undefined;
  keptStreak?: number | undefined;
  captionOverride?: string | undefined;
  lossDeckKey?: string | undefined;
};

export type VoicePlayOutcome = {
  ok: boolean;
  category: VoiceCategory;
  file: string;
  lineId?: string | undefined;
  characterId?: VoiceCharacterId | undefined;
  characterName?: string | undefined;
  caption?: string | undefined;
  error?: string | undefined;
};

type AudioMixSettings = Pick<
  GameSettings,
  'sfxVolume' | 'voiceVolume' | 'musicVolume' | 'masterMuted' | 'voiceEnabled' | 'captionsEnabled'
> & {
  musicEnabled?: boolean | undefined;
  musicTrackId?: MusicTrackId | undefined;
  battleMusicInMatches?: boolean | undefined;
  audioOffsetMs?: number | undefined;
};

const DEFAULT_MIX: AudioMixSettings = {
  sfxVolume: 0.85,
  voiceVolume: 0.9,
  musicVolume: 0.35,
  musicEnabled: true,
  musicTrackId: DEFAULT_MUSIC_TRACK_ID,
  battleMusicInMatches: false,
  masterMuted: false,
  voiceEnabled: true,
  captionsEnabled: true,
  audioOffsetMs: 0,
};

const RECENT_LINES_STORAGE_KEY = 'atoz:audio:recentLines';
const MUTE_TRASH_TALK_STORAGE_KEY = 'atoz:muteTrashTalk';
const RECENT_LINES_LIMIT = 5;

const SFX_FILES: Record<string, string> = {
  key_correct_1: 'audio/sfx/key_correct_1.mp3',
  key_correct_2: 'audio/sfx/key_correct_2.mp3',
  key_correct_3: 'audio/sfx/key_correct_3.mp3',
  key_wrong: 'audio/sfx/key_wrong.mp3',
  combo_tick: 'audio/sfx/combo_tick.mp3',
  countdown: 'audio/sfx/countdown.mp3',
  countdown_go: 'audio/sfx/countdown_go.mp3',
  tick_last5: 'audio/sfx/tick_last5.mp3',
  finish: 'audio/sfx/finish.mp3',
  elo_up: 'audio/sfx/elo_up.mp3',
  elo_down: 'audio/sfx/elo_down.mp3',
  rank_up: 'audio/sfx/rank_up.mp3',
  rank_down: 'audio/sfx/rank_down.mp3',
  crowd_cheer: 'audio/sfx/crowd_cheer.mp3',
};

const STING_FILES: Record<'win' | 'lose' | 'pb', string> = {
  win: 'audio/music/win.mp3',
  lose: 'audio/music/lose.mp3',
  pb: 'audio/music/pb.mp3',
};

export type MusicContextMode = 'menu' | 'battle' | 'silent';

const VOICE_MANIFEST_REL = 'audio/voice/manifest.json';
const COUNTDOWN_MANIFEST_REL = 'audio/voice/countdown-manifest.json';

const COUNTDOWN_VOICE_MAP: Record<number, VoiceCategory> = {
  5: 'countdown_5',
  4: 'countdown_4',
  3: 'countdown_3',
  2: 'countdown_2',
  1: 'countdown_1',
  0: 'countdown_go',
};

/**
 * Extra tail padding appended to packed voice sprite slices (inside the 160ms
 * silence gap between clips) so MP3 encoder/decoder priming delay never chops
 * the end of short clips like "GO!".
 */
export const SPRITE_TAIL_PAD_SEC = 0.12;
/** Smooth linear fade-out at the tail of each sprite slice to prevent clicks. */
export const SPRITE_END_FADE_SEC = 0.03;

export function computeSpriteSlicePlayback(
  startMs: number,
  durationMs: number,
  bufferDurationSec?: number
): { offsetSec: number; durSec: number; fadeStartOffsetSec: number } {
  const offsetSec = Math.max(0, startMs / 1000);
  const rawDurSec = Math.max(0.12, durationMs / 1000) + SPRITE_TAIL_PAD_SEC;
  const durSec =
    typeof bufferDurationSec === 'number' &&
    Number.isFinite(bufferDurationSec) &&
    bufferDurationSec > offsetSec
      ? Math.min(rawDurSec, Math.max(0.05, bufferDurationSec - offsetSec))
      : rawDurSec;
  const fadeStartOffsetSec = Math.max(0, durSec - SPRITE_END_FADE_SEC);
  return { offsetSec, durSec, fadeStartOffsetSec };
}

export function resolveWebviewAssetUrl(relativePath: string): string {
  const cleaned = relativePath.replace(/^\/+/, '');
  const base =
    typeof document !== 'undefined' && document.baseURI
      ? document.baseURI
      : typeof window !== 'undefined' && window.location?.href
        ? window.location.href
        : 'http://localhost/';
  try {
    const parsedBase = new URL(base);
    if (parsedBase.pathname.startsWith('/play/')) {
      return new URL(`/${cleaned}`, parsedBase.origin).toString();
    }
  } catch {
    // Fall back to standard URL resolution
  }
  return new URL(cleaned, base).toString();
}

export function resolveResultVoicePriority(
  params: ResultVoiceParams
): { category: VoiceCategory; promotedTier?: TierName | undefined } | null {
  if (params.promotedTier) {
    return { category: 'rank_up', promotedTier: params.promotedTier };
  }
  if (params.demoted) return { category: 'rank_down' };
  if (params.tookRank1) return { category: 'hype_rank1' };
  if (params.enteredTop5) return { category: 'hype_top5' };
  if (params.isNewPb) return { category: 'hype_pb' };
  if (params.beatGremlin) return { category: 'gremlin_win' };
  if (params.lostToGremlin) return { category: 'gremlin_lose' };
  if (params.beatBoss) return { category: 'boss_win' };
  if (params.lostToBoss) return { category: 'boss_lose' };
  if (params.suddenDeathDied) return { category: 'roast_sudden_death' };
  if (params.wonTug) return { category: 'hype_tug_win' };
  if (params.lostTug) return { category: 'roast_tug_lose' };
  if (params.wonSteal) return { category: 'hype_steal' };
  if (params.lostSteal) return { category: 'roast_steal' };
  if (params.matchWon) return { category: 'match_win' };
  if (params.matchLost) return { category: 'match_lose' };
  if (params.wonDuel) return { category: 'hype_win' };
  if (params.closeLoss) return { category: 'roast_close_loss' };
  if (params.soloFailed) return { category: 'roast_solo_fail' };
  if (params.lostToBot) return { category: 'roast_lost_bot' };
  if (params.lostToHuman) return { category: 'roast_lost_player' };
  if ((params.keptStreak ?? 0) >= 3) return { category: 'hype_streak' };
  return null;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, Math.max(0, ms));
  });
}

function trimSilentStart(ctx: AudioContext, buf: AudioBuffer, threshold = 0.003): AudioBuffer {
  if (buf.length === 0 || buf.numberOfChannels === 0) return buf;
  const ch0 = buf.getChannelData(0);
  let firstNonZero = 0;
  while (firstNonZero < ch0.length && Math.abs(ch0[firstNonZero] ?? 0) < threshold) {
    firstNonZero++;
  }
  if (firstNonZero <= 0 || firstNonZero >= ch0.length) return buf;

  const trimmedLen = Math.max(1, ch0.length - firstNonZero);
  const out = ctx.createBuffer(buf.numberOfChannels, trimmedLen, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    out.copyToChannel(buf.getChannelData(c).subarray(firstNonZero), c, 0);
  }
  return out;
}

/**
 * Strips MP3 encoder priming/padding silence from loop edges and overlaps a 12ms
 * equal-power splice from tail -> head so `AudioBufferSourceNode.loop = true`
 * repeats cleanly with zero gap and zero click.
 */
export function prepareSeamlessLoopBuffer(
  ctx: Pick<AudioContext, 'createBuffer'>,
  buf: AudioBuffer,
  threshold = 0.0012
): AudioBuffer {
  if (buf.numberOfChannels === 0 || buf.length < 4096) return buf;
  const ch0 = buf.getChannelData(0);
  const maxScan = Math.min(4800, Math.floor(buf.length / 6));

  let start = 0;
  while (start < maxScan && Math.abs(ch0[start] ?? 0) < threshold) {
    start++;
  }
  let end = buf.length;
  while (end - start > 4096 && buf.length - end < maxScan && Math.abs(ch0[end - 1] ?? 0) < threshold) {
    end--;
  }

  const trimmedLen = end - start;
  const overlap = Math.min(Math.floor(buf.sampleRate * 0.012), Math.floor(trimmedLen / 8));
  if (overlap <= 0 || trimmedLen - overlap < 2048) return buf;

  const outLen = trimmedLen - overlap;
  const out = ctx.createBuffer(buf.numberOfChannels, outLen, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c);
    const dst = new Float32Array(outLen);
    dst.set(src.subarray(start, start + outLen));
    for (let i = 0; i < overlap; i++) {
      const a = (i / overlap) * (Math.PI / 2);
      const headWeight = Math.sin(a);
      const tailWeight = Math.cos(a);
      dst[i] = (src[start + i] ?? 0) * headWeight + (src[end - overlap + i] ?? 0) * tailWeight;
    }
    out.copyToChannel(dst, c, 0);
  }
  return out;
}

export type ExplainerPlaybackState = 'loading' | 'playing' | 'fallback';

export const EXPLAINER_LOAD_TIMEOUT_MS = 3000;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private countdownVoiceGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private lobbyGain: GainNode | null = null;
  private previewGain: GainNode | null = null;

  private sfxBuffers = new Map<string, AudioBuffer>();
  private musicBuffers = new Map<string, AudioBuffer>();
  private musicFetchPromises = new Map<string, Promise<AudioBuffer | null>>();
  private rawAudioBytes = new Map<string, ArrayBuffer>();
  private rawAudioFetchPromises = new Map<string, Promise<ArrayBuffer | null>>();
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceDecodePromises = new Map<string, Promise<{ buffer: AudioBuffer | null; error?: string | undefined }>>();
  private fallbackClickBuf: AudioBuffer | null = null;

  private unlocked = false;
  private sfxPreloading = false;
  private musicPreloading = false;
  private voiceManifest: VoiceManifestEntry[] | null = null;
  private voiceLoadPromise: Promise<void> | null = null;
  private countdownManifest: VoiceManifestEntry[] | null = null;
  private countdownLoadPromise: Promise<void> | null = null;
  private countdownDeck: string[] = [];
  private activeCountdownActorId: string | null = null;
  private lastCountdownActorId: string | null = null;
  private countdownTickRunActorId: string | null = null;
  private activeAnnouncerId: DailyAnnouncerId = 'announcer';
  private recentLineIds: string[] = [];

  private currentMusicSource: AudioBufferSourceNode | null = null;
  private currentLobbySource: AudioBufferSourceNode | null = null;
  private currentLobbyTrackId: PlayableMusicTrackId | null = null;
  private previewSource: AudioBufferSourceNode | null = null;
  private previewTrackId: PlayableMusicTrackId | null = null;
  private previewSeq = 0;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewListeners = new Set<(trackId: PlayableMusicTrackId | null) => void>();
  private currentVoiceSource: AudioBufferSourceNode | null = null;
  private currentVoiceNodeGain: GainNode | null = null;
  private scheduledCountdownPreGoSources: AudioBufferSourceNode[] = [];
  private scheduledCountdownGoSources: AudioBufferSourceNode[] = [];
  private activeCountdownGoCount = 0;

  private audioReady = false;
  private audioPreloadPromise: Promise<boolean> | null = null;
  private audioReadyListeners = new Set<(ready: boolean) => void>();

  private lobbyWanted = false;
  private musicContext: MusicContextMode = 'silent';
  private lobbySwitchSeq = 0;
  private lobbyFadeTimer: ReturnType<typeof setTimeout> | null = null;
  private tabHidden = false;
  private voiceDuckActive = false;
  private countdownDuckActive = false;
  private countdownDuckTimer: ReturnType<typeof setTimeout> | null = null;
  private stingDuckActive = false;
  private voicePlaying = false;

  private voicePlaySeq = 0;
  private resultSeqToken = 0;
  private captionSeq = 0;
  private captionListeners = new Set<(caption: ActiveVoiceCaption | null) => void>();
  private voicePlayingListeners = new Set<(playing: boolean) => void>();
  private mix: AudioMixSettings = { ...DEFAULT_MIX };

  constructor() {
    this.loadRecentLineHistory();
  }

  private loadRecentLineHistory(): void {
    try {
      const raw =
        typeof window !== 'undefined' && window.localStorage
          ? window.localStorage.getItem(RECENT_LINES_STORAGE_KEY)
          : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.recentLineIds = parsed
            .filter((x): x is string => typeof x === 'string')
            .slice(-RECENT_LINES_LIMIT);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private recordPlayedLine(lineKey: string): void {
    const filtered = this.recentLineIds.filter((id) => id !== lineKey);
    filtered.push(lineKey);
    this.recentLineIds = filtered.slice(-RECENT_LINES_LIMIT);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(RECENT_LINES_STORAGE_KEY, JSON.stringify(this.recentLineIds));
      }
    } catch {
      // ignore storage errors
    }
  }

  getRecentLineIds(): readonly string[] {
    return this.recentLineIds;
  }

  setActiveAnnouncer(announcerId: DailyAnnouncerId): void {
    this.activeAnnouncerId = DAILY_ANNOUNCER_IDS.includes(announcerId)
      ? announcerId
      : 'announcer';
  }

  setActiveDayKey(dayKey: string): void {
    const char = getDailyAnnouncerForDay(dayKey);
    this.activeAnnouncerId = char.id;
  }

  getTrashTalkMuted(): boolean {
    try {
      return typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(MUTE_TRASH_TALK_STORAGE_KEY) === '1'
        : false;
    } catch {
      return false;
    }
  }

  setTrashTalkMuted(muted: boolean): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUTE_TRASH_TALK_STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // ignore storage errors
    }
  }

  getActiveAnnouncerId(): DailyAnnouncerId {
    return this.activeAnnouncerId;
  }

  isVoicePlaying(): boolean {
    return this.voicePlaying;
  }

  subscribeVoicePlaying(fn: (playing: boolean) => void): () => void {
    this.voicePlayingListeners.add(fn);
    return () => {
      this.voicePlayingListeners.delete(fn);
    };
  }

  private setVoicePlaying(playing: boolean): void {
    if (this.voicePlaying === playing) return;
    this.voicePlaying = playing;
    for (const fn of this.voicePlayingListeners) {
      fn(playing);
    }
  }

  private isMusicAudible(): boolean {
    return (
      !this.mix.masterMuted &&
      this.mix.musicEnabled !== false &&
      this.mix.musicVolume > 0.01
    );
  }

  private isBgmAudible(): boolean {
    return this.isMusicAudible() && this.mix.musicTrackId !== 'off';
  }

  private resolveDesiredPlayableTrackId(): PlayableMusicTrackId | null {
    if (this.tabHidden || this.previewTrackId !== null || !this.isBgmAudible()) {
      return null;
    }
    if (this.musicContext === 'menu') {
      const selected = this.mix.musicTrackId ?? DEFAULT_MUSIC_TRACK_ID;
      return isPlayableMusicTrackId(selected) ? selected : null;
    }
    if (this.musicContext === 'battle') {
      return this.mix.battleMusicInMatches ? BATTLE_MUSIC_TRACK_ID : null;
    }
    return null;
  }

  configureMix(mix: AudioMixSettings): void {
    const resolvedTrackId: MusicTrackId = isValidMusicTrackId(mix.musicTrackId)
      ? mix.musicTrackId
      : this.mix.musicTrackId ?? DEFAULT_MUSIC_TRACK_ID;
    this.mix = {
      ...DEFAULT_MIX,
      ...mix,
      musicEnabled: mix.musicEnabled ?? true,
      musicTrackId: resolvedTrackId,
      battleMusicInMatches: mix.battleMusicInMatches ?? this.mix.battleMusicInMatches ?? false,
      audioOffsetMs: clampAudioOffsetMs(mix.audioOffsetMs ?? this.mix.audioOffsetMs ?? 0),
    };
    this.syncGains();
    this.ensureDesiredMusicState(220);
  }

  getMix(): Readonly<AudioMixSettings> {
    return this.mix;
  }

  getAudioOffsetMs(): number {
    return clampAudioOffsetMs(this.mix.audioOffsetMs ?? 0);
  }

  isAudioReady(): boolean {
    return this.audioReady;
  }

  subscribeAudioReady(fn: (ready: boolean) => void): () => void {
    this.audioReadyListeners.add(fn);
    return () => {
      this.audioReadyListeners.delete(fn);
    };
  }

  private markAudioReady(): void {
    if (this.audioReady) return;
    this.audioReady = true;
    for (const fn of this.audioReadyListeners) {
      fn(true);
    }
  }

  /**
   * Fetches and decodes ALL SFX, music, and active voice sprites upfront into
   * AudioBuffers so countdowns and races have zero lazy-loading latency.
   */
  preloadAllAudioReady(): Promise<boolean> {
    if (this.audioReady) return Promise.resolve(true);
    if (this.audioPreloadPromise) return this.audioPreloadPromise;

    this.audioPreloadPromise = (async () => {
      const ctx = this.ensureContext(true);
      if (!ctx) {
        this.markAudioReady();
        return false;
      }
      this.sfxPreloading = true;
      this.musicPreloading = true;
      // Preload ONLY lightweight SFX (~160 KB), result stings (~100 KB), and manifest.json (~120 KB)
      // so first keypress has zero delay. Voice sprite MP3s (~8.4 MB total) are strictly lazy-loaded
      // on demand when a voice line from that character is actually played.
      const fastReady = Promise.all([
        this.preloadAllSfx(ctx),
        this.preloadAllMusic(ctx),
      ]);
      void this.ensureVoiceManifestLoaded();
      await fastReady;
      this.markAudioReady();
      return true;
    })().catch((err) => {
      console.warn(
        `[audio] preloadAllAudioReady failed silently: ${err instanceof Error ? err.message : String(err)}`
      );
      this.markAudioReady();
      return false;
    });

    return this.audioPreloadPromise;
  }

  /**
   * Ensures countdown SFX + voice manifest + countdown announcer sprite are decoded
   * before scheduling a 3-2-1-GO countdown so "Three! Two! One! GO!" lands on exact beats.
   * Safe-capped by timeoutMs so slow networks never stall a race start.
   */
  async ensureCountdownVoiceReady(timeoutMs = 2000): Promise<boolean> {
    const work = (async () => {
      await Promise.all([
        this.preloadAllAudioReady(),
        this.ensureVoiceManifestLoaded(),
        this.ensureCountdownManifestLoaded(),
      ]);
      const ctx = this.ensureContext(true);
      if (!ctx || !this.mix.voiceEnabled || this.mix.masterMuted) return true;
      const entries = this.getAllCountdownEntries();
      const spriteFiles = Array.from(
        new Set(
          entries
            .filter((e) => e.category === 'countdown_3' && e.available)
            .map((e) => e.file)
        )
      );
      if (spriteFiles.length === 0) return true;
      await Promise.all(
        spriteFiles
          .filter((file) => !this.voiceBuffers.has(file))
          .map(async (file) => {
            const res = await this.fetchDecodeBuffer(ctx, file, false);
            if (res.buffer) {
              this.voiceBuffers.set(file, res.buffer);
            }
          })
      );
      return spriteFiles.some((file) => this.voiceBuffers.has(file));
    })().catch(() => false);

    return Promise.race([
      work,
      new Promise<boolean>((resolve) => {
        globalThis.setTimeout(() => resolve(false), Math.max(250, timeoutMs));
      }),
    ]);
  }

  getAudioClockSec(): number | null {
    return this.ctx ? this.ctx.currentTime : null;
  }

  getOutputLatencySec(): number {
    return this.ctx ? resolveOutputLatencySec(this.ctx) : 0;
  }

  isVoiceDuckingMusic(): boolean {
    return this.voiceDuckActive || this.countdownDuckActive;
  }

  getPreviewTrackId(): PlayableMusicTrackId | null {
    return this.previewTrackId;
  }

  subscribePreviewTrack(fn: (trackId: PlayableMusicTrackId | null) => void): () => void {
    this.previewListeners.add(fn);
    return () => {
      this.previewListeners.delete(fn);
    };
  }

  private setPreviewTrackId(trackId: PlayableMusicTrackId | null): void {
    if (this.previewTrackId === trackId) return;
    this.previewTrackId = trackId;
    for (const fn of this.previewListeners) {
      fn(trackId);
    }
  }

  getVoicePlaySeq(): number {
    return this.voicePlaySeq;
  }

  getActiveMusicTrackId(): PlayableMusicTrackId | null {
    return this.currentLobbyTrackId;
  }

  subscribeCaptions(fn: (caption: ActiveVoiceCaption | null) => void): () => void {
    this.captionListeners.add(fn);
    return () => {
      this.captionListeners.delete(fn);
    };
  }

  private emitCaption(
    category: VoiceCategory,
    caption: string,
    holdMs = 2600,
    meta?: {
      characterName?: string | undefined;
      skippable?: boolean | undefined;
      customNote?: string | undefined;
    }
  ): void {
    if (!this.mix.captionsEnabled) return;
    const seq = ++this.captionSeq;
    const payload: ActiveVoiceCaption = {
      id: seq,
      category,
      caption,
      ...(meta?.customNote ? { customNote: meta.customNote } : {}),
      ...(meta?.characterName ? { characterName: meta.characterName } : {}),
      ...(meta?.skippable ? { skippable: true } : {}),
    };
    for (const fn of this.captionListeners) {
      fn(payload);
    }
    globalThis.setTimeout(() => {
      if (this.captionSeq === seq) {
        for (const fn of this.captionListeners) {
          fn(null);
        }
      }
    }, Math.max(1800, holdMs));
  }

  private clearActiveCaption(): void {
    this.captionSeq += 1;
    for (const fn of this.captionListeners) {
      fn(null);
    }
  }

  /**
   * Unlocks AudioContext synchronously on user tap/keypress and starts decoding
   * SFX, lightweight result stings, and active voice manifest clips.
   * Looping BGM tracks stay unloaded until needed/selected/previewed (lazy loading).
   */
  unlockFromGesture(): void {
    const wasUnlocked = this.unlocked;
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (!this.sfxPreloading || !this.musicPreloading) {
      void this.preloadAllAudioReady();
    }
    if (!wasUnlocked || (this.lobbyWanted && !this.currentLobbySource)) {
      this.ensureDesiredMusicState(450);
    }
  }

  preloadAfterFirstRace(): void {
    const ctx = this.ensureContext();
    if (ctx) {
      if (!this.musicPreloading) {
        this.musicPreloading = true;
        void this.preloadAllMusic(ctx);
      }
    }
    // Load only the lightweight voice manifest JSON; voice sprites stay strictly lazy on demand.
    void this.ensureVoiceManifestLoaded();
  }

  setExternalVoiceDucking(active: boolean): void {
    if (this.voiceDuckActive === active) return;
    this.voiceDuckActive = active;
    this.syncGains();
  }

  private getEffectiveMusicVolume(): number {
    if (!this.isBgmAudible() || this.tabHidden || this.previewTrackId !== null || this.stingDuckActive) {
      return 0;
    }
    const base = Math.max(0, Math.min(1, this.mix.musicVolume));
    return this.isVoiceDuckingMusic() ? base * VOICE_DUCK_GAIN_MULTIPLIER : base;
  }

  private getEffectiveStingVolume(): number {
    if (!this.isMusicAudible() || this.tabHidden) return 0;
    const base = Math.max(0, Math.min(1, this.mix.musicVolume));
    return this.voiceDuckActive ? base * VOICE_DUCK_GAIN_MULTIPLIER : base;
  }

  private getPreviewGainVolume(): number {
    if (this.mix.masterMuted || this.tabHidden || !this.previewTrackId) return 0;
    const base = this.mix.musicVolume > 0.05 ? this.mix.musicVolume : 0.35;
    return Math.max(0, Math.min(1, base));
  }

  private syncGains(): void {
    if (!this.ctx) return;
    const muteMult = this.mix.masterMuted ? 0 : 1;
    const now = this.ctx.currentTime;
    if (this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(
        Math.max(0, Math.min(1, this.mix.sfxVolume)) * muteMult,
        now,
        0.015
      );
    }
    if (this.voiceGain) {
      const v = this.mix.voiceEnabled ? this.mix.voiceVolume : 0;
      this.voiceGain.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * muteMult, now, 0.015);
    }
    if (this.countdownVoiceGain) {
      const v = this.mix.voiceEnabled ? this.mix.voiceVolume : 0;
      this.countdownVoiceGain.gain.setTargetAtTime(
        Math.max(0, Math.min(1, v)) * muteMult,
        now,
        0.015
      );
    }
    const musicEff = this.getEffectiveMusicVolume();
    const stingEff = this.getEffectiveStingVolume();
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(this.currentMusicSource ? stingEff : musicEff, now, 0.04);
    }
    if (this.lobbyGain && (this.lobbyWanted || this.currentLobbySource)) {
      this.lobbyGain.gain.setTargetAtTime(musicEff, now, 0.06);
    }
    if (this.previewGain && this.previewSource) {
      this.previewGain.gain.setTargetAtTime(this.getPreviewGainVolume(), now, 0.04);
    }
  }

  private ensureContext(allowAutoCreate = false): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.unlocked && !allowAutoCreate) return null;
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.sfxGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();
      this.countdownVoiceGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.lobbyGain = this.ctx.createGain();
      this.previewGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.voiceGain.connect(this.ctx.destination);
      this.countdownVoiceGain.connect(this.ctx.destination);
      this.musicGain.connect(this.ctx.destination);
      this.lobbyGain.connect(this.ctx.destination);
      this.previewGain.connect(this.ctx.destination);
      this.lobbyGain.gain.setValueAtTime(0, this.ctx.currentTime);
      this.previewGain.gain.setValueAtTime(0, this.ctx.currentTime);
      this.buildInstantFallbackClick(this.ctx);
      this.syncGains();
    }

    if (this.ctx.state === 'suspended' && !this.tabHidden) {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private async ensureResumedContext(): Promise<AudioContext | null> {
    const ctx = this.ensureContext(true);
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return null;
      }
    }
    return ctx.state === 'running' ? ctx : null;
  }

  private async ensureResumedContextWithin(timeoutMs: number): Promise<AudioContext | null> {
    const ctx = this.ensureContext(true);
    if (!ctx) return null;
    if (ctx.state === 'running') return ctx;
    if (timeoutMs <= 0) return null;

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        ctx.resume(),
        new Promise<void>((resolve) => {
          timer = globalThis.setTimeout(resolve, timeoutMs);
        }),
      ]);
    } catch {
      return null;
    } finally {
      if (timer !== null) globalThis.clearTimeout(timer);
    }
    const finalState = (ctx as { state: AudioContextState }).state;
    return finalState === 'running' ? ctx : null;
  }

  private async fetchRawAudioBytes(relPath: string): Promise<{ bytes: ArrayBuffer | null; error?: string | undefined }> {
    const cached = this.rawAudioBytes.get(relPath);
    if (cached) return { bytes: cached };

    const existing = this.rawAudioFetchPromises.get(relPath);
    if (existing) {
      const b = await existing;
      return b ? { bytes: b } : { bytes: null, error: 'fetch_failed' };
    }

    let lastError: string | undefined;
    const p = (async () => {
      try {
        const resolvedUrl = resolveWebviewAssetUrl(relPath);
        const res = await fetch(resolvedUrl);
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          console.warn(`[audio] Failed to fetch ${relPath}: HTTP ${res.status}`);
          return null;
        }
        const arr = await res.arrayBuffer();
        this.rawAudioBytes.set(relPath, arr);
        return arr;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'fetch/decode failure';
        console.warn(`[audio] Failed to fetch ${relPath}: ${lastError}`);
        return null;
      } finally {
        this.rawAudioFetchPromises.delete(relPath);
      }
    })();

    this.rawAudioFetchPromises.set(relPath, p);
    const bytes = await p;
    return bytes ? { bytes } : { bytes: null, error: lastError ?? 'fetch/decode failure' };
  }

  private buildInstantFallbackClick(ctx: AudioContext): void {
    if (this.fallbackClickBuf) return;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.04);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const imp = i < 14 ? (1 - i / 14) * 0.85 : 0;
      const tone = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.01) * 0.55;
      data[i] = Math.max(-1, Math.min(1, imp + tone));
    }
    this.fallbackClickBuf = buf;
  }

  private async fetchDecodeBuffer(
    ctx: AudioContext,
    relPath: string,
    trimSilence = true
  ): Promise<{ buffer: AudioBuffer | null; error?: string | undefined }> {
    const cachedBuf = this.voiceBuffers.get(relPath);
    if (cachedBuf) return { buffer: cachedBuf };

    const cacheKey = `${trimSilence ? 'T' : 'R'}:${relPath}`;
    const inFlight = this.voiceDecodePromises.get(cacheKey);
    if (inFlight) return inFlight;

    const promise = (async (): Promise<{ buffer: AudioBuffer | null; error?: string | undefined }> => {
      try {
        const cachedBytes = this.rawAudioBytes.get(relPath);
        let arr: ArrayBuffer | null = cachedBytes ? cachedBytes.slice(0) : null;
        if (!arr) {
          const existingRaw = this.rawAudioFetchPromises.get(relPath);
          if (existingRaw) {
            const b = await existingRaw;
            arr = b ? b.slice(0) : null;
          } else {
            const resolvedUrl = resolveWebviewAssetUrl(relPath);
            const res = await fetch(resolvedUrl);
            if (!res.ok) {
              console.warn(`[audio] Failed to fetch ${relPath}: HTTP ${res.status}`);
              return { buffer: null, error: `HTTP ${res.status}` };
            }
            arr = await res.arrayBuffer();
          }
        }
        if (!arr) {
          return { buffer: null, error: 'fetch/decode failure' };
        }
        const decoded = await ctx.decodeAudioData(arr);
        return { buffer: trimSilence ? trimSilentStart(ctx, decoded) : decoded };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'fetch/decode failure';
        console.warn(`[audio] Failed to decode ${relPath}: ${msg}`);
        return {
          buffer: null,
          error: msg,
        };
      } finally {
        this.voiceDecodePromises.delete(cacheKey);
      }
    })();

    this.voiceDecodePromises.set(cacheKey, promise);
    return promise;
  }

  private async preloadAllSfx(ctx: AudioContext): Promise<void> {
    await Promise.all(
      Object.entries(SFX_FILES).map(async ([key, relPath]) => {
        try {
          if (this.sfxBuffers.has(key)) return;
          const res = await this.fetchDecodeBuffer(ctx, relPath, true);
          if (res.buffer) this.sfxBuffers.set(key, res.buffer);
        } catch (err) {
          console.warn(
            `[audio] SFX preload failed for ${relPath}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      })
    );
  }

  private async preloadAllMusic(ctx: AudioContext): Promise<void> {
    await Promise.all(
      Object.entries(STING_FILES).map(async ([key, relPath]) => {
        try {
          if (this.musicBuffers.has(key)) return;
          const res = await this.fetchDecodeBuffer(ctx, relPath, true);
          if (res.buffer) {
            this.musicBuffers.set(key, res.buffer);
          }
        } catch (err) {
          console.warn(
            `[audio] Sting preload failed for ${relPath}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      })
    );
  }

  private async loadBgmBuffer(
    ctx: AudioContext,
    trackId: PlayableMusicTrackId
  ): Promise<AudioBuffer | null> {
    const cached = this.musicBuffers.get(trackId);
    if (cached) return cached;

    const existingPromise = this.musicFetchPromises.get(trackId);
    if (existingPromise) return existingPromise;

    const spec = getMusicTrackSpec(trackId);
    if (!spec) return null;

    const loadPromise = this.fetchDecodeBuffer(ctx, spec.file, false)
      .then((res) => {
        if (!res.buffer) return null;
        const seamless = prepareSeamlessLoopBuffer(ctx, res.buffer);
        this.musicBuffers.set(trackId, seamless);
        return seamless;
      })
      .finally(() => {
        this.musicFetchPromises.delete(trackId);
      });

    this.musicFetchPromises.set(trackId, loadPromise);
    return loadPromise;
  }

  /**
   * Preloads manifest + today's daily rule explainer files into memory/AudioBuffer
   * after the first interactive frame without blocking initial paint.
   */
  async preloadDailyExplainersAfterFirstPaint(ruleIds: readonly string[]): Promise<void> {
    if (this.mix.masterMuted || !this.mix.voiceEnabled) return;
    const entries = await this.ensureVoiceManifestLoaded();
    const clipCategories = new Set<string>(['explain_troll_daily']);
    for (const rid of ruleIds) {
      const r = getRuleById(rid);
      if (r?.explainerClipId) clipCategories.add(r.explainerClipId);
    }
    const targetFiles = new Map<string, boolean>();
    for (const e of entries) {
      if (!e.available || !clipCategories.has(e.category)) continue;
      if (!targetFiles.has(e.file)) {
        targetFiles.set(e.file, typeof e.startMs !== 'number');
      }
    }
    await Promise.all(
      Array.from(targetFiles.entries()).map(async ([relFile, trimSilence]) => {
        if (this.ctx && this.ctx.state === 'running') {
          if (!this.voiceBuffers.has(relFile)) {
            const res = await this.fetchDecodeBuffer(this.ctx, relFile, trimSilence);
            if (res.buffer) this.voiceBuffers.set(relFile, res.buffer);
          }
        } else {
          await this.fetchRawAudioBytes(relFile);
        }
      })
    );
  }

  setMusicContext(mode: MusicContextMode, fadeMs = 420): void {
    this.musicContext = mode;
    this.lobbyWanted = mode !== 'silent';
    this.ensureDesiredMusicState(fadeMs);
  }

  setLobbyMusicWanted(wanted: boolean, fadeMs = 420): void {
    this.setMusicContext(wanted ? 'menu' : 'silent', fadeMs);
  }

  handleVisibilityChange(hidden: boolean): void {
    if (this.tabHidden === hidden) return;
    this.tabHidden = hidden;

    if (hidden) {
      if (this.previewTrackId !== null) {
        this.stopMusicPreview(false);
      }
      this.stopLobbyImmediate();
      if (
        this.ctx &&
        this.ctx.state === 'running' &&
        typeof (this.ctx as { suspend?: (() => Promise<void>) | undefined }).suspend === 'function'
      ) {
        void (this.ctx as unknown as { suspend: () => Promise<void> }).suspend().catch(() => undefined);
      }
      return;
    }

    if (
      this.ctx &&
      this.ctx.state === 'suspended' &&
      this.unlocked &&
      typeof this.ctx.resume === 'function'
    ) {
      void this.ctx
        .resume()
        .then(() => {
          this.syncGains();
          this.ensureDesiredMusicState(350);
        })
        .catch(() => undefined);
    } else {
      this.syncGains();
      this.ensureDesiredMusicState(350);
    }
  }

  private ensureDesiredMusicState(fadeMs = 420): void {
    if (this.lobbyFadeTimer) {
      globalThis.clearTimeout(this.lobbyFadeTimer);
      this.lobbyFadeTimer = null;
    }

    const desired = this.resolveDesiredPlayableTrackId();
    if (!desired) {
      this.lobbySwitchSeq += 1;
      if (this.currentLobbySource) {
        const shouldFade =
          fadeMs > 0 &&
          !this.tabHidden &&
          !this.mix.masterMuted &&
          this.previewTrackId === null &&
          this.ctx !== null &&
          this.lobbyGain !== null;
        if (shouldFade && this.ctx && this.lobbyGain) {
          const now = this.ctx.currentTime;
          const tau = Math.max(0.03, fadeMs / 3500);
          this.lobbyGain.gain.setTargetAtTime(0, now, tau);
          this.lobbyFadeTimer = globalThis.setTimeout(() => {
            if (!this.resolveDesiredPlayableTrackId()) {
              this.stopLobbyImmediate();
            }
          }, fadeMs);
        } else {
          this.stopLobbyImmediate();
        }
      } else {
        this.stopLobbyImmediate();
      }
      return;
    }

    if (this.currentLobbySource && this.currentLobbyTrackId === desired) {
      this.syncGains();
      return;
    }

    if (!this.unlocked) return;

    const mySeq = ++this.lobbySwitchSeq;
    // Stop any previous track before starting the newly selected track so two loops never overlap.
    this.stopLobbyImmediate();
    void this.startLobbyTrack(desired, fadeMs, mySeq);
  }

  private stopLobbyImmediate(): void {
    if (this.lobbyFadeTimer) {
      globalThis.clearTimeout(this.lobbyFadeTimer);
      this.lobbyFadeTimer = null;
    }
    try {
      if (this.currentLobbySource) {
        this.currentLobbySource.stop();
        this.currentLobbySource.disconnect();
      }
    } catch {
      // ignore stopped lobby source
    }
    this.currentLobbySource = null;
    this.currentLobbyTrackId = null;
    if (this.ctx && this.lobbyGain) {
      this.lobbyGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
  }

  private async startLobbyTrack(
    trackId: PlayableMusicTrackId,
    fadeMs: number,
    switchSeq: number
  ): Promise<void> {
    if (!this.unlocked || this.resolveDesiredPlayableTrackId() !== trackId) return;
    if (switchSeq !== this.lobbySwitchSeq) return;

    const ctx = await this.ensureResumedContext();
    if (
      !ctx ||
      !this.lobbyGain ||
      switchSeq !== this.lobbySwitchSeq ||
      this.resolveDesiredPlayableTrackId() !== trackId ||
      this.currentLobbySource
    ) {
      return;
    }

    const buf = await this.loadBgmBuffer(ctx, trackId);
    if (
      !buf ||
      !this.lobbyGain ||
      switchSeq !== this.lobbySwitchSeq ||
      this.resolveDesiredPlayableTrackId() !== trackId ||
      this.currentLobbySource
    ) {
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.lobbyGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    src.connect(this.lobbyGain);
    this.currentLobbySource = src;
    this.currentLobbyTrackId = trackId;
    src.start(0);
    this.lobbyGain.gain.setTargetAtTime(
      this.getEffectiveMusicVolume(),
      ctx.currentTime,
      Math.max(0.04, fadeMs / 3500)
    );
  }

  async previewMusicTrack(trackId: PlayableMusicTrackId): Promise<boolean> {
    this.unlockFromGesture();
    this.stopMusicPreview(false);

    const mySeq = ++this.previewSeq;
    this.setPreviewTrackId(trackId);
    // Pause looping BGM immediately so preview never overlaps active music.
    this.lobbySwitchSeq += 1;
    this.stopLobbyImmediate();

    if (this.tabHidden || this.mix.masterMuted) {
      this.setPreviewTrackId(null);
      return false;
    }

    const ctx = await this.ensureResumedContext();
    if (!ctx || !this.previewGain || mySeq !== this.previewSeq) {
      if (mySeq === this.previewSeq) {
        this.setPreviewTrackId(null);
      }
      return false;
    }

    const buf = await this.loadBgmBuffer(ctx, trackId);
    if (!buf || !this.previewGain || mySeq !== this.previewSeq || this.tabHidden || this.mix.masterMuted) {
      if (mySeq === this.previewSeq) {
        this.setPreviewTrackId(null);
        this.ensureDesiredMusicState(300);
      }
      return false;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.previewGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    src.connect(this.previewGain);
    this.previewSource = src;
    src.start(0);
    this.previewGain.gain.setTargetAtTime(this.getPreviewGainVolume(), ctx.currentTime, 0.04);

    this.previewTimer = globalThis.setTimeout(() => {
      if (mySeq === this.previewSeq) {
        this.stopMusicPreview(true);
      }
    }, 10_000);
    return true;
  }

  stopMusicPreview(resumeDesiredBgm = true): void {
    this.previewSeq += 1;
    if (this.previewTimer) {
      globalThis.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    try {
      if (this.previewSource) {
        this.previewSource.stop();
        this.previewSource.disconnect();
      }
    } catch {
      // ignore stopped preview source
    }
    this.previewSource = null;
    if (this.ctx && this.previewGain) {
      this.previewGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
    this.setPreviewTrackId(null);
    if (resumeDesiredBgm) {
      this.ensureDesiredMusicState(300);
    }
  }

  private playSfxBuffer(key: string, playbackRate = 1, gainScale = 1): boolean {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain || this.mix.masterMuted) return false;
    const buf = this.sfxBuffers.get(key);
    if (!buf) return false;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    if (gainScale !== 1) {
      const localGain = ctx.createGain();
      localGain.gain.value = gainScale;
      src.connect(localGain);
      localGain.connect(this.sfxGain);
    } else {
      src.connect(this.sfxGain);
    }
    src.start(0);
    return true;
  }

  playKeyHit(index: number, profile: AudioProfile, keyDownTsPerf?: number, comboCount = 0): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.unlockFromGesture();
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;

    const variant = (Math.floor(Math.random() * 3) + 1) as 1 | 2 | 3;
    const keyName = `key_correct_${variant}`;
    const baseRate = profile === 'thock' ? 0.92 : profile === 'clicky' ? 1.18 : 1.05;
    const curve = 0.96 + ((index % 6) / 6) * 0.09;
    const feverLift = comboCount >= 5 ? Math.min(0.14, (comboCount - 4) * 0.007) : 0;
    const rate = baseRate * (curve + feverLift);

    const played = this.playSfxBuffer(keyName, rate, 0.95);
    if (!played && this.fallbackClickBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.fallbackClickBuf;
      src.playbackRate.value = rate;
      src.connect(this.sfxGain);
      src.start(0);
    }

    const isDev = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
    if (isDev && keyDownTsPerf !== undefined) {
      const elapsed = performance.now() - keyDownTsPerf;
      console.debug(`[soundEngine] key->audio schedule latency: ${elapsed.toFixed(2)}ms`);
    }
  }

  playKeyUp(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer('key_correct_1', profile === 'clicky' ? 1.35 : 1.18, 0.22);
  }

  playStun(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    if (!this.playSfxBuffer('key_wrong', 1, 0.9)) {
      const ctx = this.ensureContext();
      if (!ctx || !this.sfxGain) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.1);
      g.gain.setValueAtTime(0.3, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  playFalseStart(profile: AudioProfile): void {
    this.playStun(profile);
  }

  playComboTick(comboCount: number, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    const step = Math.min(12, Math.max(0, comboCount - 5));
    const rate = 1 + step * 0.045;
    this.playSfxBuffer('combo_tick', rate, 0.65);
  }

  playLast5Tick(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer('tick_last5', 1, 0.72);
  }

  hasActiveCountdownGo(): boolean {
    return this.activeCountdownGoCount > 0;
  }

  private applySpriteEndFade(
    envGain: GainNode,
    startWhen: number,
    durSec: number,
    fadeStartOffsetSec: number
  ): void {
    const gParam = envGain.gain as AudioParam & {
      linearRampToValueAtTime?: ((v: number, t: number) => void) | undefined;
    };
    gParam.setValueAtTime(1, startWhen);
    if (fadeStartOffsetSec > 0 && fadeStartOffsetSec < durSec) {
      gParam.setValueAtTime(1, startWhen + fadeStartOffsetSec);
      if (typeof gParam.linearRampToValueAtTime === 'function') {
        gParam.linearRampToValueAtTime(0.0001, startWhen + durSec);
      } else {
        gParam.setTargetAtTime(0.0001, startWhen + fadeStartOffsetSec, SPRITE_END_FADE_SEC / 3);
      }
    }
  }

  private trackGoSource(src: AudioBufferSourceNode, list?: AudioBufferSourceNode[]): void {
    this.activeCountdownGoCount += 1;
    let decremented = false;
    const markEnded = () => {
      if (decremented) return;
      decremented = true;
      this.activeCountdownGoCount = Math.max(0, this.activeCountdownGoCount - 1);
      if (list) {
        const idx = list.indexOf(src);
        if (idx >= 0) list.splice(idx, 1);
      }
    };
    const prevEnded = src.onended;
    src.onended = (ev: Event) => {
      markEnded();
      if (typeof prevEnded === 'function') {
        prevEnded.call(src, ev);
      }
    };
  }

  private getAllCountdownEntries(): VoiceManifestEntry[] {
    return [...(this.countdownManifest ?? []), ...(this.voiceManifest ?? [])];
  }

  /**
   * Lists all unique countdown actor IDs available across countdown-manifest.json
   * and manifest.json (10 distinct actors: Adam announcer + 9 dedicated countdown voices).
   */
  getAvailableCountdownActorIds(): string[] {
    const entries = this.getAllCountdownEntries();
    const categoriesByActor = new Map<string, Set<string>>();
    for (const entry of entries) {
      if (!entry.available || !entry.characterId) continue;
      if (!entry.category.startsWith('countdown_')) continue;
      let set = categoriesByActor.get(entry.characterId);
      if (!set) {
        set = new Set<string>();
        categoriesByActor.set(entry.characterId, set);
      }
      set.add(entry.category);
    }
    const ids: string[] = [];
    for (const [actorId, cats] of categoriesByActor.entries()) {
      if (
        cats.has('countdown_3') &&
        cats.has('countdown_2') &&
        cats.has('countdown_1') &&
        cats.has('countdown_go')
      ) {
        ids.push(actorId);
      }
    }
    return ids;
  }

  getLastCountdownActorId(): string | null {
    return this.lastCountdownActorId;
  }

  private advanceCountdownActor(requireBuffered: boolean): string | null {
    const allIds = this.getAvailableCountdownActorIds();
    if (allIds.length === 0) return null;

    const entries = this.getAllCountdownEntries();
    let eligible = allIds;
    if (requireBuffered) {
      const buffered = allIds.filter((actorId) => {
        const sample =
          entries.find(
            (e) =>
              e.characterId === actorId &&
              e.category === 'countdown_go' &&
              e.available
          ) ??
          entries.find(
            (e) =>
              e.characterId === actorId &&
              e.category === 'countdown_3' &&
              e.available
          );
        return Boolean(sample && this.voiceBuffers.has(sample.file));
      });
      if (buffered.length > 0) {
        eligible = buffered;
      }
    }

    const eligibleSet = new Set(eligible);
    this.countdownDeck = this.countdownDeck.filter((id) => eligibleSet.has(id));
    if (this.countdownDeck.length === 0) {
      const fresh = [...eligible];
      for (let i = fresh.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fresh[i], fresh[j]] = [fresh[j]!, fresh[i]!];
      }
      if (fresh.length > 1 && fresh[0] === this.lastCountdownActorId) {
        const swapIdx = 1 + Math.floor(Math.random() * (fresh.length - 1));
        [fresh[0], fresh[swapIdx]] = [fresh[swapIdx]!, fresh[0]!];
      }
      this.countdownDeck = fresh;
    } else if (
      this.countdownDeck.length > 1 &&
      this.countdownDeck[0] === this.lastCountdownActorId
    ) {
      const altIdx = this.countdownDeck.findIndex((id) => id !== this.lastCountdownActorId);
      if (altIdx > 0) {
        [this.countdownDeck[0], this.countdownDeck[altIdx]] = [
          this.countdownDeck[altIdx]!,
          this.countdownDeck[0]!,
        ];
      }
    }

    const chosen = this.countdownDeck.shift() ?? eligible[0] ?? null;
    if (chosen) {
      this.lastCountdownActorId = chosen;
      this.activeCountdownActorId = chosen;
    }
    return chosen;
  }

  private resolveCountdownVoiceEntry(
    voiceCat: VoiceCategory,
    actorId: string | null
  ): VoiceManifestEntry | undefined {
    const entries = this.getAllCountdownEntries();
    if (actorId) {
      const exact = entries.find(
        (e) => e.category === voiceCat && e.available && e.characterId === actorId
      );
      if (exact) return exact;
    }
    const announcerMatch = entries.find(
      (e) =>
        e.category === voiceCat &&
        e.available &&
        (!e.characterId || e.characterId === this.activeAnnouncerId)
    );
    return announcerMatch ?? entries.find((e) => e.category === voiceCat && e.available);
  }

  private playCountdownVoiceImmediate(
    voiceCat: VoiceCategory,
    isGo: boolean,
    actorId: string | null = this.activeCountdownActorId
  ): void {
    if (!this.mix.voiceEnabled || this.mix.masterMuted || this.mix.voiceVolume <= 0.01) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.countdownVoiceGain) return;
    const pick = this.resolveCountdownVoiceEntry(voiceCat, actorId);
    if (!pick) return;

    const startNode = (voiceBuf: AudioBuffer) => {
      if (!this.ctx || !this.countdownVoiceGain) return;
      const vSrc = this.ctx.createBufferSource();
      vSrc.buffer = voiceBuf;
      const envGain = this.ctx.createGain();
      const when = this.ctx.currentTime;
      vSrc.connect(envGain);
      envGain.connect(this.countdownVoiceGain);
      if (isGo) {
        this.scheduledCountdownGoSources.push(vSrc);
        this.trackGoSource(vSrc, this.scheduledCountdownGoSources);
      }
      if (typeof pick.startMs === 'number') {
        const slice = computeSpriteSlicePlayback(
          pick.startMs,
          pick.durationMs ?? 700,
          voiceBuf.duration
        );
        this.applySpriteEndFade(envGain, when, slice.durSec, slice.fadeStartOffsetSec);
        vSrc.start(when, slice.offsetSec, slice.durSec);
      } else {
        envGain.gain.setValueAtTime(1, when);
        vSrc.start(when);
      }
    };

    const cached = this.voiceBuffers.get(pick.file);
    if (cached) {
      startNode(cached);
      return;
    }
    const isSprite = typeof pick.startMs === 'number';
    void this.fetchDecodeBuffer(ctx, pick.file, !isSprite).then((res) => {
      if (res.buffer) {
        this.voiceBuffers.set(pick.file, res.buffer);
        startNode(res.buffer);
      }
    });
  }

  private setCountdownDuck(durationMs: number): void {
    if (this.countdownDuckTimer) {
      globalThis.clearTimeout(this.countdownDuckTimer);
      this.countdownDuckTimer = null;
    }
    this.countdownDuckActive = true;
    this.syncGains();
    this.countdownDuckTimer = globalThis.setTimeout(() => {
      this.countdownDuckTimer = null;
      this.countdownDuckActive = false;
      this.syncGains();
    }, Math.max(250, durationMs));
  }

  private clearCountdownDuck(): void {
    if (this.countdownDuckTimer) {
      globalThis.clearTimeout(this.countdownDuckTimer);
      this.countdownDuckTimer = null;
    }
    if (this.countdownDuckActive) {
      this.countdownDuckActive = false;
      this.syncGains();
    }
  }

  playCountdownTick(stepRemaining: number, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;

    this.setCountdownDuck(stepRemaining === 0 ? 1100 : 1400);

    const voiceCategory = COUNTDOWN_VOICE_MAP[stepRemaining];
    if (voiceCategory && this.mix.voiceEnabled) {
      if (stepRemaining >= 3 || this.countdownTickRunActorId === null) {
        this.countdownTickRunActorId = this.advanceCountdownActor(false);
      }
      // Dedicated countdown voice channel: never shares currentVoiceSource so
      // race start or stopActiveVoice() can never chop off "GO!".
      this.playCountdownVoiceImmediate(
        voiceCategory,
        stepRemaining === 0,
        this.countdownTickRunActorId
      );
      if (stepRemaining === 0) {
        this.countdownTickRunActorId = null;
      }
    }

    if (stepRemaining === 0) {
      const ctx = this.ensureContext();
      const goBuf = this.sfxBuffers.get('countdown_go');
      if (ctx && this.sfxGain && goBuf) {
        const src = ctx.createBufferSource();
        src.buffer = goBuf;
        src.connect(this.sfxGain);
        this.scheduledCountdownGoSources.push(src);
        this.trackGoSource(src, this.scheduledCountdownGoSources);
        src.start(ctx.currentTime);
        return;
      }
      if (!this.playSfxBuffer('countdown_go', 1, 1.0)) {
        if (!ctx || !this.sfxGain) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523, now);
        osc.frequency.exponentialRampToValueAtTime(1046, now + 0.18);
        g.gain.setValueAtTime(0.45, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(now);
        osc.stop(now + 0.29);
      }
      return;
    }

    const rateMap: Record<number, number> = {
      5: 0.86,
      4: 0.93,
      3: 1.0,
      2: 1.1,
      1: 1.22,
    };
    const rate = rateMap[stepRemaining] ?? 1;
    if (!this.playSfxBuffer('countdown', rate, 0.68)) {
      const ctx = this.ensureContext();
      if (!ctx || !this.sfxGain) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420 * rate, now);
      osc.frequency.exponentialRampToValueAtTime(560 * rate, now + 0.1);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.13);
    }
  }

  private fadeOutAndStopVoice(
    src: AudioBufferSourceNode | null,
    nodeGain: GainNode | null
  ): void {
    if (!src) return;
    try {
      if (this.ctx && nodeGain) {
        const now = this.ctx.currentTime;
        const gParam = nodeGain.gain as AudioParam & {
          cancelScheduledValues?: ((t: number) => void) | undefined;
          linearRampToValueAtTime?: ((v: number, t: number) => void) | undefined;
        };
        gParam.cancelScheduledValues?.(now);
        gParam.setValueAtTime(Math.max(0.0001, gParam.value ?? 1), now);
        if (typeof gParam.linearRampToValueAtTime === 'function') {
          gParam.linearRampToValueAtTime(0.0001, now + VOICE_CANCEL_FADE_SEC);
        } else {
          gParam.setTargetAtTime(0.0001, now, VOICE_CANCEL_FADE_SEC / 3);
        }
        src.stop(now + VOICE_CANCEL_FADE_SEC + 0.005);
      } else {
        src.stop();
        src.disconnect();
      }
    } catch {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped voice source
      }
    }
  }

  cancelScheduledCountdown(opts?: { preserveGo?: boolean | undefined }): void {
    const preGo = this.scheduledCountdownPreGoSources;
    this.scheduledCountdownPreGoSources = [];
    for (const src of preGo) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped countdown source
      }
    }
    if (!opts?.preserveGo) {
      this.clearCountdownDuck();
      const goList = this.scheduledCountdownGoSources;
      this.scheduledCountdownGoSources = [];
      for (const src of goList) {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // Ignore already stopped GO source
        }
      }
      this.activeCountdownGoCount = 0;
    }
  }

  /**
   * Schedules an entire N..1..GO countdown in ONE AudioContext burst
   * (zero setTimeout/setInterval jitter). Returns the exact CountdownSchedule
   * so requestAnimationFrame can drive visuals & race start off ctx.currentTime.
   *
   * Countdown voices route through the dedicated `countdownVoiceGain` channel
   * with +120ms tail padding + 30ms end fade, and GO sources are isolated from
   * pre-GO ticks so transitioning from 'countdown' -> 'racing' never cuts "GO!".
   */
  scheduleCountdownAudio(params: {
    stepCount: number;
    profile: AudioProfile;
    leadInSec?: number | undefined;
  }): {
    schedule: CountdownSchedule;
    cancel: (opts?: { preserveGo?: boolean | undefined }) => void;
  } | null {
    this.cancelScheduledCountdown({ preserveGo: false });
    this.unlockFromGesture();
    const ctx = this.ensureContext(true);
    if (!ctx || !this.sfxGain) return null;

    const schedule = computeCountdownSchedule({
      ctxCurrentTimeSec: ctx.currentTime,
      stepCount: params.stepCount,
      leadInSec: params.leadInSec ?? DEFAULT_COUNTDOWN_LEAD_IN_SEC,
      outputLatencySec: resolveOutputLatencySec(ctx),
      userOffsetMs: this.getAudioOffsetMs(),
    });

    if (params.profile === 'mute' || this.mix.masterMuted) {
      return { schedule, cancel: (opts) => this.cancelScheduledCountdown(opts) };
    }

    const duckDurMs = Math.ceil(
      Math.max(1.2, schedule.goAtAudioSec - ctx.currentTime + 1.1) * 1000
    );
    this.setCountdownDuck(duckDurMs);

    const rateMap: Record<number, number> = {
      5: 0.86,
      4: 0.93,
      3: 1.0,
      2: 1.1,
      1: 1.22,
    };

    const preGoSources: AudioBufferSourceNode[] = [];
    const goSources: AudioBufferSourceNode[] = [];
    const chosenActorId = this.advanceCountdownActor(true);

    for (const step of schedule.steps) {
      const when = Math.max(ctx.currentTime, step.audioTimeSec);
      const isGo = step.stepNum === 0;

      // 1. Schedule countdown SFX tick / GO boom directly on AudioContext clock
      const sfxKey = isGo ? 'countdown_go' : 'countdown';
      const sfxBuf = this.sfxBuffers.get(sfxKey);
      if (sfxBuf && this.sfxGain) {
        const src = ctx.createBufferSource();
        src.buffer = sfxBuf;
        src.playbackRate.value = isGo ? 1 : rateMap[step.stepNum] ?? 1;
        const localGain = ctx.createGain();
        localGain.gain.value = isGo ? 1.0 : 0.68;
        src.connect(localGain);
        localGain.connect(this.sfxGain);
        if (isGo) {
          goSources.push(src);
          this.trackGoSource(src, goSources);
        } else {
          preGoSources.push(src);
        }
        src.start(when);
      }

      // 2. Schedule countdown voice sprite slice on the dedicated countdown voice channel
      const voiceCat = COUNTDOWN_VOICE_MAP[step.stepNum];
      if (
        voiceCat &&
        this.mix.voiceEnabled &&
        this.mix.voiceVolume > 0.01 &&
        this.countdownVoiceGain
      ) {
        const pick = this.resolveCountdownVoiceEntry(voiceCat, chosenActorId);
        if (pick) {
          const voiceBuf = this.voiceBuffers.get(pick.file);
          if (voiceBuf) {
            const vSrc = ctx.createBufferSource();
            vSrc.buffer = voiceBuf;
            const envGain = ctx.createGain();
            vSrc.connect(envGain);
            envGain.connect(this.countdownVoiceGain);
            if (isGo) {
              goSources.push(vSrc);
              this.trackGoSource(vSrc, goSources);
            } else {
              preGoSources.push(vSrc);
            }
            if (typeof pick.startMs === 'number') {
              const slice = computeSpriteSlicePlayback(
                pick.startMs,
                pick.durationMs ?? 700,
                voiceBuf.duration
              );
              this.applySpriteEndFade(envGain, when, slice.durSec, slice.fadeStartOffsetSec);
              vSrc.start(when, slice.offsetSec, slice.durSec);
            } else {
              envGain.gain.setValueAtTime(1, when);
              vSrc.start(when);
            }
          } else {
            // Lazy-load countdown sprite in background without blocking the countdown SFX ticks
            const isSprite = typeof pick.startMs === 'number';
            void this.fetchDecodeBuffer(ctx, pick.file, !isSprite).then((res) => {
              if (res.buffer) this.voiceBuffers.set(pick.file, res.buffer);
            });
          }
        }
      }
    }

    this.scheduledCountdownPreGoSources = preGoSources;
    this.scheduledCountdownGoSources = goSources;
    return {
      schedule,
      cancel: (opts) => this.cancelScheduledCountdown(opts),
    };
  }

  playCrowdCheer(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.unlockFromGesture();
    this.playSfxBuffer('crowd_cheer', 1, 0.9);
  }

  playFinish(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer('finish', 1, 0.9);
  }

  playEloDelta(delta: number, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted || delta === 0) return;
    this.playSfxBuffer(delta > 0 ? 'elo_up' : 'elo_down', 1, 0.85);
  }

  playRankChange(promoted: boolean, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer(promoted ? 'rank_up' : 'rank_down', 1, 0.92);
  }

  playQueueTick(profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer('tick_last5', 0.9, 0.4);
  }

  playMatchFound(profile: AudioProfile, opts?: { allowWhenHidden?: boolean | undefined }): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    if (opts?.allowWhenHidden && this.tabHidden && typeof Audio === 'function') {
      try {
        const el = new Audio(resolveWebviewAssetUrl(SFX_FILES['elo_up']!));
        el.volume = Math.max(0, Math.min(1, this.mix.sfxVolume * 0.85));
        void el.play().catch(() => undefined);
      } catch {
        // Fallback to WebAudio buffer below
      }
    }
    this.playSfxBuffer('elo_up', 1.05, 0.85);
  }

  playRoundEnd(won: boolean, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer(won ? 'finish' : 'elo_down', 1, 0.78);
  }

  playMatchEnd(won: boolean, profile: AudioProfile): void {
    if (profile === 'mute' || this.mix.masterMuted) return;
    this.playSfxBuffer('finish', 1, 0.75);
    void this.playMusicJingle(won ? 'win' : 'lose');
  }

  stopStingJingle(): void {
    try {
      if (this.currentMusicSource) {
        this.currentMusicSource.stop();
        this.currentMusicSource.disconnect();
      }
    } catch {
      // Ignore already stopped source
    }
    this.currentMusicSource = null;
  }

  stopActiveVoice(): void {
    this.voicePlaySeq += 1;
    this.fadeOutAndStopVoice(this.currentVoiceSource, this.currentVoiceNodeGain);
    this.currentVoiceSource = null;
    this.currentVoiceNodeGain = null;
    this.voiceDuckActive = false;
    this.setVoicePlaying(false);
    this.syncGains();
    this.clearActiveCaption();
  }

  cancelResultSequence(): void {
    this.resultSeqToken += 1;
    this.stopStingJingle();
    this.stopActiveVoice();
  }

  /**
   * Plays a result sting jingle ('win' | 'lose' | 'pb') and resolves only after
   * playback completes (via onended or buffer duration fallback).
   */
  async playMusicJingle(kind: 'win' | 'lose' | 'pb'): Promise<void> {
    if (!this.isMusicAudible()) return;
    const ctx = await this.ensureResumedContext();
    if (!ctx || !this.musicGain) return;

    this.stopStingJingle();

    let buf = this.musicBuffers.get(kind) ?? null;
    if (!buf) {
      const res = await this.fetchDecodeBuffer(ctx, STING_FILES[kind], true);
      buf = res.buffer;
      if (buf) this.musicBuffers.set(kind, buf);
    }
    if (!buf || !this.musicGain) return;

    this.stingDuckActive = true;
    this.syncGains();

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.musicGain);
    this.currentMusicSource = src;

    const fallbackMs =
      typeof buf.duration === 'number' && Number.isFinite(buf.duration) && buf.duration > 0
        ? Math.ceil(buf.duration * 1000) + 40
        : 2200;

    try {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          if (this.currentMusicSource === src) {
            this.currentMusicSource = null;
          }
          resolve();
        };
        const timer = globalThis.setTimeout(done, fallbackMs);
        src.onended = () => {
          globalThis.clearTimeout(timer);
          done();
        };
        src.start(0);
      });
    } finally {
      this.stingDuckActive = false;
      this.syncGains();
    }
  }

  private async ensureCountdownManifestLoaded(): Promise<VoiceManifestEntry[]> {
    if (this.countdownManifest) return this.countdownManifest;
    if (!this.countdownLoadPromise) {
      const manifestUrl = resolveWebviewAssetUrl(COUNTDOWN_MANIFEST_REL);
      this.countdownLoadPromise = fetch(manifestUrl)
        .then(async (res) => {
          if (!res.ok) {
            this.countdownManifest = [];
            return;
          }
          const json = (await res.json()) as {
            entries?: Array<Partial<VoiceManifestEntry> & { text?: string }>;
          };
          this.countdownManifest = Array.isArray(json.entries)
            ? json.entries
                .filter(
                  (
                    entry
                  ): entry is Partial<VoiceManifestEntry> & {
                    text?: string;
                    file: string;
                    category: VoiceCategory;
                    id: string;
                  } => Boolean(entry && entry.id && entry.category && entry.file)
                )
                .map((entry) => ({
                  id: entry.id,
                  characterId: entry.characterId,
                  characterName: entry.characterName,
                  category: entry.category,
                  file: entry.file.replace(/^\/+/, ''),
                  startMs: entry.startMs,
                  durationMs: entry.durationMs,
                  caption: entry.caption ?? entry.text ?? '',
                  available: entry.available ?? true,
                }))
            : [];
        })
        .catch(() => {
          this.countdownManifest = [];
        });
    }
    await this.countdownLoadPromise;
    return this.countdownManifest ?? [];
  }

  private async ensureVoiceManifestLoaded(): Promise<VoiceManifestEntry[]> {
    void this.ensureCountdownManifestLoaded();
    if (this.voiceManifest) return this.voiceManifest;
    if (!this.voiceLoadPromise) {
      const manifestUrl = resolveWebviewAssetUrl(VOICE_MANIFEST_REL);
      this.voiceLoadPromise = fetch(manifestUrl)
        .then(async (res) => {
          if (!res.ok) {
            console.info(`[voice] manifest url=${manifestUrl} ok=false error=HTTP_${res.status}`);
            this.voiceManifest = [];
            return;
          }
          const json = (await res.json()) as { entries?: VoiceManifestEntry[] };
          this.voiceManifest = Array.isArray(json.entries)
            ? json.entries
                .filter((entry) => !isSkippedLegacyVoiceId(entry.id))
                .map((entry) => ({
                  ...entry,
                  file: entry.file.replace(/^\/+/, ''),
                }))
            : [];
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'manifest fetch failed';
          console.info(`[voice] manifest url=${manifestUrl} ok=false error=${msg}`);
          this.voiceManifest = [];
        });
    }
    await this.voiceLoadPromise;
    return this.voiceManifest ?? [];
  }

  private resolveCharacterForCategory(_category: VoiceCategory): VoiceCharacterId | undefined {
    return undefined;
  }

  /**
   * Section 7 strict runtime guard: plays ONLY the explainer clip registered for `ruleId`.
   * If the ruleId is unknown or its exact clip is missing/unavailable, displays the rule text
   * caption ONLY with NO voice — never plays another rule's clip.
   */
  async playRuleExplainer(
    ruleId: string,
    opts?: { skippable?: boolean | undefined }
  ): Promise<VoicePlayOutcome> {
    const rule = getRuleById(ruleId);
    if (!rule) {
      console.warn(`[voice] Unknown ruleId="${ruleId}" — refusing fallback clip.`);
      return {
        ok: false,
        category: 'explain_solo_classic_sprint',
        file: 'none',
        error: 'unknown_rule_id',
      };
    }

    const clipCategory = rule.explainerClipId as VoiceCategory;
    const entries = await this.ensureVoiceManifestLoaded();
    const exactMatch =
      entries.find(
        (e) =>
          e.category === clipCategory &&
          e.characterId === this.activeAnnouncerId &&
          e.available
      ) ?? entries.find((e) => e.category === clipCategory && e.available);
    if (!exactMatch) {
      // Runtime guard: show caption text only, ZERO voice, never play another rule's clip!
      this.emitCaption(clipCategory, rule.explainerScript, 4200, {
        skippable: opts?.skippable ?? true,
      });
      console.warn(
        `[voice] Missing explainer clip for ruleId=${ruleId} clip=${clipCategory}; showing text caption only.`
      );
      return {
        ok: false,
        category: clipCategory,
        file: 'none',
        caption: rule.explainerScript,
        error: 'missing_rule_explainer_clip',
      };
    }

    return this.playVoiceLine(clipCategory, {
      ...(exactMatch.characterId ? { characterIdOverride: exactMatch.characterId } : {}),
      captionOverride: rule.explainerScript,
      skippable: opts?.skippable ?? true,
    });
  }

  /**
   * v0.0.31: Plays 1 or more rule explainer clips back-to-back (e.g. a 2-rule
   * challenge like Typo Tax + Relay 52). Stops cleanly if skipped / superseded.
   */
  async playRuleExplainerSequence(
    ruleIds: readonly string[],
    opts?: {
      skippable?: boolean | undefined;
      suppressCaption?: boolean | undefined;
      loadTimeoutMs?: number | undefined;
      onPlaybackState?: ((state: ExplainerPlaybackState, reason?: string) => void) | undefined;
      onStep?: ((index: number, ruleId: string) => void) | undefined;
    }
  ): Promise<VoicePlayOutcome[]> {
    const unique = ruleIds.filter((id, idx) => Boolean(id) && ruleIds.indexOf(id) === idx);
    const outcomes: VoicePlayOutcome[] = [];
    for (let i = 0; i < unique.length; i++) {
      const ruleId = unique[i]!;
      opts?.onStep?.(i, ruleId);
      const rule = getRuleById(ruleId);
      if (!rule) continue;
      const clipCategory = rule.explainerClipId as VoiceCategory;
      const outcome = await this.playVoiceLine(clipCategory, {
        captionOverride: rule.explainerScript,
        suppressCaption: opts?.suppressCaption,
        skippable: opts?.skippable ?? true,
        loadTimeoutMs: opts?.loadTimeoutMs ?? EXPLAINER_LOAD_TIMEOUT_MS,
        onPlaybackState: opts?.onPlaybackState,
      });
      outcomes.push(outcome);
      if (outcome.error === 'superseded') {
        break;
      }
    }
    return outcomes;
  }

  /**
   * v0.0.31: Plays the short round-result announcer clip
   * ("Round one. You win." / "Round one. You lost." / "Round one. Draw.").
   */
  async playRoundResultVoice(
    roundNumber: number,
    outcome: 'win' | 'lose' | 'draw'
  ): Promise<VoicePlayOutcome> {
    const category = resolveRoundResultVoiceCategory(roundNumber, outcome);
    if (!category) {
      return {
        ok: false,
        category: 'round_5_draw',
        file: 'none',
        error: 'no_clip_for_round_6_plus',
      };
    }
    const clampedRound = Math.max(1, Math.min(5, Math.floor(roundNumber)));
    return this.playVoiceLine(category, {
      suppressCaption: true,
      skippable: true,
      ...(outcome === 'lose' ? { lossDeckContextKey: `match-round:${clampedRound}` } : {}),
    });
  }

  /**
   * v0.0.30: Plays the voice explainer clip for a Home/Modes feature.
   * Respects masterMuted (returns muted outcome with zero audio playback so card shows text only).
   * Daily Cup reuses `explain_cup_daily`.
   */
  async playFeatureExplainer(
    featureId: string,
    opts?: {
      suppressCaption?: boolean | undefined;
      loadTimeoutMs?: number | undefined;
      onPlaybackState?: ((state: ExplainerPlaybackState, reason?: string) => void) | undefined;
    }
  ): Promise<VoicePlayOutcome> {
    const feature = getFeatureExplainerById(featureId);
    if (!feature) {
      opts?.onPlaybackState?.('fallback', 'unknown_feature_id');
      return {
        ok: false,
        category: 'explain_feature_ranked',
        file: 'none',
        error: 'unknown_feature_id',
      };
    }

    const clipCategory = feature.explainerClipId;
    if (this.mix.masterMuted || !this.mix.voiceEnabled || this.mix.voiceVolume <= 0.01) {
      opts?.onPlaybackState?.('fallback', 'muted');
      return {
        ok: false,
        category: clipCategory,
        file: 'none',
        caption: feature.explainerScript,
        error: 'muted',
      };
    }

    opts?.onPlaybackState?.('loading');
    const entries = await this.ensureVoiceManifestLoaded();
    const exactMatch =
      entries.find(
        (e) =>
          e.category === clipCategory &&
          e.characterId === this.activeAnnouncerId &&
          e.available
      ) ?? entries.find((e) => e.category === clipCategory && e.available);
    if (!exactMatch) {
      opts?.onPlaybackState?.('fallback', 'missing_feature_explainer_clip');
      return {
        ok: false,
        category: clipCategory,
        file: 'none',
        caption: feature.explainerScript,
        error: 'missing_feature_explainer_clip',
      };
    }

    return this.playVoiceLine(clipCategory, {
      ...(exactMatch.characterId ? { characterIdOverride: exactMatch.characterId } : {}),
      captionOverride: feature.explainerScript,
      suppressCaption: opts?.suppressCaption ?? true,
      skippable: true,
      loadTimeoutMs: opts?.loadTimeoutMs ?? EXPLAINER_LOAD_TIMEOUT_MS,
      onPlaybackState: opts?.onPlaybackState,
    });
  }

  /**
   * Section 5: Plays a pre-generated Friend Trash Talk line from the ElevenLabs cast.
   * Respects the opponent's one-tap "Mute trash talk" toggle in localStorage.
   * Displays `{senderUsername} says: "{line}"` with optional text-only customNote underneath.
   */
  async playFriendTauntById(
    tauntId: string,
    senderUsername: string,
    customNote?: string | null | undefined,
    opts?: { bypassMute?: boolean | undefined }
  ): Promise<VoicePlayOutcome> {
    const { getFriendTauntById } = await import('../../shared/taunts');
    const taunt = getFriendTauntById(tauntId);
    if (!taunt) {
      return { ok: false, category: 'friend_intro', file: 'none', error: 'unknown_taunt_id' };
    }
    if (!opts?.bypassMute && this.getTrashTalkMuted()) {
      return {
        ok: false,
        category: taunt.category,
        file: 'none',
        error: 'trash_talk_muted',
      };
    }

    const caption = `${senderUsername} says: "${taunt.text}"`;
    const note = customNote?.trim() || undefined;
    return this.playVoiceLine(taunt.category, {
      tauntIdOverride: taunt.id,
      captionOverride: caption,
      customNote: note,
      skippable: true,
    });
  }

  /**
   * Plays the challenger's chosen taunt on the first loss in a Friend Duel / Custom Challenge,
   * then rotates through all available `friend_win` lines without repeating until all 20 are used.
   */
  async playFriendLossTaunt(params: {
    contextKey: string;
    initialWinId?: string | null | undefined;
    senderUsername: string;
    customNote?: string | null | undefined;
    bypassMute?: boolean | undefined;
  }): Promise<VoicePlayOutcome> {
    if (!params.bypassMute && this.getTrashTalkMuted()) {
      return {
        ok: false,
        category: 'friend_win',
        file: 'none',
        error: 'trash_talk_muted',
      };
    }

    const [entries, { FRIEND_WIN_TAUNTS }, { commitLossLineDeck, resolveChallengeLossTaunt }] =
      await Promise.all([
        this.ensureVoiceManifestLoaded(),
        import('../../shared/taunts'),
        import('../../shared/lossTauntDeck'),
      ]);
    const manifestWinIds = entries
      .filter((e) => e.category === 'friend_win' && e.available && e.tauntId)
      .map((e) => e.tauntId!);
    const allowedIds =
      manifestWinIds.length > 0
        ? manifestWinIds
        : FRIEND_WIN_TAUNTS.filter((t) => !isSkippedLegacyVoiceId(t.id)).map((t) => t.id);

    const resolved = resolveChallengeLossTaunt({
      contextKey: params.contextKey,
      initialWinId: params.initialWinId,
      allowedIds,
      commit: false,
    });
    if (!resolved) {
      return { ok: false, category: 'friend_win', file: 'none', error: 'unknown_taunt_id' };
    }

    const caption = `${params.senderUsername} says: "${resolved.taunt.text}"`;
    const note = resolved.usedInitialPick ? params.customNote?.trim() || undefined : undefined;
    const outcome = await this.playVoiceLine('friend_win', {
      tauntIdOverride: resolved.taunt.id,
      captionOverride: caption,
      customNote: note,
      skippable: true,
    });

    if (
      outcome.error !== 'superseded' &&
      outcome.error !== 'load_timeout' &&
      outcome.error !== 'to_record'
    ) {
      commitLossLineDeck(resolved.storageKey, resolved.nextState);
    }
    return outcome;
  }

  async previewFriendTauntById(tauntId: string): Promise<VoicePlayOutcome> {
    this.unlockFromGesture();
    const { getFriendTauntById } = await import('../../shared/taunts');
    const taunt = getFriendTauntById(tauntId);
    if (!taunt) {
      return { ok: false, category: 'friend_intro', file: 'none', error: 'unknown_taunt_id' };
    }
    return this.playVoiceLine(taunt.category, {
      tauntIdOverride: taunt.id,
      captionOverride: `"${taunt.text}"`,
      skippable: true,
    });
  }

  async playVoiceLine(
    category: VoiceCategory,
    opts?: {
      promotedTier?: TierName | undefined;
      suppressCaption?: boolean | undefined;
      captionOverride?: string | undefined;
      customNote?: string | undefined;
      tauntIdOverride?: string | undefined;
      characterIdOverride?: VoiceCharacterId | undefined;
      skippable?: boolean | undefined;
      loadTimeoutMs?: number | undefined;
      lossDeckContextKey?: string | undefined;
      onPlaybackState?: ((state: ExplainerPlaybackState, reason?: string) => void) | undefined;
    }
  ): Promise<VoicePlayOutcome> {
    const mySeq = ++this.voicePlaySeq;
    if (TO_RECORD_VOICE_CATEGORIES.has(category)) {
      opts?.onPlaybackState?.('fallback', 'to_record');
      return { ok: false, category, file: 'none', error: 'to_record' };
    }
    const isCountdownLine = category.startsWith('countdown_');
    const isLongExplainer =
      category === 'welcome_first_visit' || category.startsWith('explain_');

    const loadTimeoutMs = opts?.loadTimeoutMs;
    const deadlineAtMs =
      typeof loadTimeoutMs === 'number' && Number.isFinite(loadTimeoutMs) && loadTimeoutMs > 0
        ? Date.now() + loadTimeoutMs
        : null;
    const remainBudgetMs = () =>
      deadlineAtMs === null ? Number.POSITIVE_INFINITY : Math.max(0, deadlineAtMs - Date.now());

    if (!this.mix.voiceEnabled && (!this.mix.captionsEnabled || opts?.suppressCaption)) {
      opts?.onPlaybackState?.('fallback', 'voice_and_captions_disabled');
      if (!isCountdownLine) {
        console.info(`[voice] category=${category} file=none ok=false error=voice_and_captions_disabled`);
      }
      return { ok: false, category, file: 'none', error: 'voice_and_captions_disabled' };
    }

    if (this.mix.voiceEnabled && !this.mix.masterMuted && this.mix.voiceVolume > 0.01) {
      opts?.onPlaybackState?.('loading');
    }

    const withBudget = <T>(p: Promise<T>, timeoutValue: T): Promise<T> => {
      if (deadlineAtMs === null) return p;
      const ms = remainBudgetMs();
      if (ms <= 0) return Promise.resolve(timeoutValue);
      return new Promise<T>((resolve, reject) => {
        const timer = globalThis.setTimeout(() => resolve(timeoutValue), ms);
        p.then(
          (val) => {
            globalThis.clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            globalThis.clearTimeout(timer);
            reject(err);
          }
        );
      });
    };

    const entries = await withBudget(this.ensureVoiceManifestLoaded(), null);
    if (mySeq !== this.voicePlaySeq) {
      return { ok: false, category, file: 'none', error: 'superseded' };
    }
    if (entries === null) {
      opts?.onPlaybackState?.('fallback', 'load_timeout');
      if (opts?.captionOverride && !opts?.suppressCaption) {
        this.emitCaption(category, opts.captionOverride, 3600, { skippable: true });
      }
      return { ok: false, category, file: 'none', error: 'load_timeout' };
    }

    let pool = entries.filter((e) => e.category === category);
    if (pool.length === 0) {
      opts?.onPlaybackState?.('fallback', 'no_manifest_entries');
      if (!isCountdownLine) {
        console.info(`[voice] category=${category} file=none ok=false error=no_manifest_entries`);
      }
      return { ok: false, category, file: 'none', error: 'no_manifest_entries' };
    }

    // Filter to a specific character only when explicitly requested; otherwise pick across the
    // full role-assigned category pool (mixing male + female actors with non-repeating rotation).
    const targetChar = opts?.characterIdOverride ?? this.resolveCharacterForCategory(category);
    if (targetChar) {
      const charPool = pool.filter((e) => e.characterId === targetChar);
      if (charPool.length > 0) {
        pool = charPool;
      }
    }
    if (opts?.tauntIdOverride) {
      const exactTaunt = pool.filter((e) => e.tauntId === opts.tauntIdOverride);
      if (exactTaunt.length > 0) {
        pool = exactTaunt;
      }
    }

    const spokenPool = pool.filter((e) => e.available);
    if (spokenPool.length > 0 && this.mix.voiceEnabled && !this.mix.masterMuted) {
      pool = spokenPool;
    }

    if (category === 'rank_up' && opts?.promotedTier) {
      const needle = opts.promotedTier.toLowerCase();
      const matched = pool.filter((e) => e.caption.toLowerCase().includes(needle));
      if (matched.length > 0) pool = matched;
    }

    // Full-deck no-repeat rotation for losing lines per (challenge/mode + voice);
    // keep the recent-5 exclusion for non-loss lines and skip tracking for countdown ticks.
    const entryKey = (e: VoiceManifestEntry): string =>
      e.tauntId ?? e.id ?? `${e.file}#${e.startMs ?? 0}`;
    const shouldRotateLossDeck =
      !isCountdownLine && !opts?.tauntIdOverride && isLossVoiceCategory(category);
    const lossDeckMod = shouldRotateLossDeck ? await import('../../shared/lossTauntDeck') : null;
    if (mySeq !== this.voicePlaySeq) {
      return { ok: false, category, file: 'none', error: 'superseded' };
    }
    const preparedLossDeck = lossDeckMod
      ? lossDeckMod.prepareLossLineFromDeck({
          contextKey: opts?.lossDeckContextKey ?? `mode:${category}`,
          category,
          voiceId: targetChar ?? 'cast',
          availableLineIds: pool.map(entryKey),
        })
      : null;

    let pick: VoiceManifestEntry | undefined;
    if (preparedLossDeck) {
      pick = pool.find((e) => entryKey(e) === preparedLossDeck.pickedId) ?? pool[0];
    } else {
      let candidates = pool;
      if (!isCountdownLine && pool.length > 1) {
        const recentSet = new Set(this.recentLineIds);
        const fresh = pool.filter((e) => !recentSet.has(entryKey(e)));
        if (fresh.length > 0) {
          candidates = fresh;
        } else {
          // Every item in a tiny pool was in recent 5 -> pick least recently heard
          const leastRecent = [...pool].sort(
            (a, b) => this.recentLineIds.indexOf(entryKey(a)) - this.recentLineIds.indexOf(entryKey(b))
          );
          candidates = [leastRecent[0]!];
        }
      }
      pick = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
    }
    if (!pick) {
      return { ok: false, category, file: 'none', error: 'empty_pick' };
    }

    const pickKey = entryKey(pick);
    const captionText = opts?.captionOverride ?? pick.caption;
    const skippable = opts?.skippable ?? isLongExplainer;
    const commitLossDeckIfNeeded = () => {
      if (preparedLossDeck && lossDeckMod) {
        lossDeckMod.commitLossLineDeck(preparedLossDeck.storageKey, preparedLossDeck.nextState);
      }
    };

    if (!this.mix.voiceEnabled) {
      opts?.onPlaybackState?.('fallback', 'voice_toggle_off');
      if (!opts?.suppressCaption) {
        commitLossDeckIfNeeded();
        this.emitCaption(category, captionText, (pick.durationMs ?? 2400) + 450, {
          characterName: pick.characterName,
          skippable,
        });
      }
      console.info(`[voice] category=${category} file=${pick.file} ok=false error=voice_toggle_off`);
      return {
        ok: false,
        category,
        file: pick.file,
        lineId: pickKey,
        characterId: pick.characterId,
        characterName: pick.characterName,
        caption: captionText,
        error: 'voice_toggle_off',
      };
    }
    if (this.mix.masterMuted || this.mix.voiceVolume <= 0.01) {
      opts?.onPlaybackState?.('fallback', 'muted_or_zero_volume');
      if (!opts?.suppressCaption) {
        commitLossDeckIfNeeded();
        this.emitCaption(category, captionText, (pick.durationMs ?? 2400) + 450, {
          characterName: pick.characterName,
          skippable,
        });
      }
      console.info(`[voice] category=${category} file=${pick.file} ok=false error=muted_or_zero_volume`);
      return {
        ok: false,
        category,
        file: pick.file,
        lineId: pickKey,
        characterId: pick.characterId,
        characterName: pick.characterName,
        caption: captionText,
        error: 'muted_or_zero_volume',
      };
    }
    if (!pick.available) {
      opts?.onPlaybackState?.('fallback', 'clip_unavailable');
      if (!opts?.suppressCaption) {
        commitLossDeckIfNeeded();
        this.emitCaption(category, captionText, (pick.durationMs ?? 2400) + 450, {
          characterName: pick.characterName,
          skippable,
        });
      }
      console.info(`[voice] category=${category} file=${pick.file} ok=false error=clip_unavailable`);
      return {
        ok: false,
        category,
        file: pick.file,
        lineId: pickKey,
        characterId: pick.characterId,
        characterName: pick.characterName,
        caption: captionText,
        error: 'clip_unavailable',
      };
    }

    const ctx =
      deadlineAtMs === null
        ? await this.ensureResumedContext()
        : await this.ensureResumedContextWithin(remainBudgetMs());
    if (mySeq !== this.voicePlaySeq) {
      return { ok: false, category, file: pick.file, lineId: pickKey, error: 'superseded' };
    }
    if (!ctx || !this.voiceGain) {
      opts?.onPlaybackState?.('fallback', 'audiocontext_locked');
      if (!opts?.suppressCaption) {
        commitLossDeckIfNeeded();
        this.emitCaption(category, captionText, (pick.durationMs ?? 2400) + 450, {
          characterName: pick.characterName,
          skippable,
        });
      }
      console.info(`[voice] category=${category} file=${pick.file} ok=false error=audiocontext_locked`);
      return {
        ok: false,
        category,
        file: pick.file,
        lineId: pickKey,
        characterId: pick.characterId,
        characterName: pick.characterName,
        caption: captionText,
        error: 'audiocontext_locked',
      };
    }

    const isSprite = typeof pick.startMs === 'number';
    let buf = this.voiceBuffers.get(pick.file) ?? null;
    if (!buf) {
      const decodePromise = this.fetchDecodeBuffer(ctx, pick.file, !isSprite);
      const res =
        deadlineAtMs === null
          ? await decodePromise
          : await withBudget(decodePromise, { buffer: null, error: 'load_timeout' as string | undefined });
      if (mySeq !== this.voicePlaySeq) {
        return { ok: false, category, file: pick.file, lineId: pickKey, error: 'superseded' };
      }
      buf = res.buffer;
      if (buf) {
        this.voiceBuffers.set(pick.file, buf);
      } else {
        const errMsg = res.error ?? 'decode_failed';
        opts?.onPlaybackState?.('fallback', errMsg);
        if (!opts?.suppressCaption) {
          this.emitCaption(category, captionText, (pick.durationMs ?? 2400) + 450, {
            characterName: pick.characterName,
            skippable,
          });
        }
        console.info(`[voice] category=${category} file=${pick.file} ok=false error=${errMsg}`);
        return {
          ok: false,
          category,
          file: pick.file,
          lineId: pickKey,
          characterId: pick.characterId,
          characterName: pick.characterName,
          caption: captionText,
          error: errMsg,
        };
      }
    }

    commitLossDeckIfNeeded();
    if (!isCountdownLine) {
      this.recordPlayedLine(pickKey);
    }

    // Cancel any previous playing voice line with a 30ms fade-out so strictly one voice line plays at a time
    this.fadeOutAndStopVoice(this.currentVoiceSource, this.currentVoiceNodeGain);
    this.currentVoiceSource = null;
    this.currentVoiceNodeGain = null;

    const decodedDurMs = isSprite
      ? (pick.durationMs ?? 2400)
      : typeof buf.duration === 'number' && Number.isFinite(buf.duration) && buf.duration > 0
        ? Math.round(buf.duration * 1000)
        : pick.durationMs ?? 2200;

    if (!opts?.suppressCaption) {
      this.emitCaption(category, captionText, decodedDurMs + 500, {
        characterName: pick.characterName,
        skippable,
        customNote: opts?.customNote,
      });
    }

    this.voiceDuckActive = true;
    this.setVoicePlaying(true);
    this.syncGains();

    const src = ctx.createBufferSource();
    const voiceEnvGain = ctx.createGain();
    voiceEnvGain.gain.setValueAtTime(1, ctx.currentTime);
    src.buffer = buf;
    src.connect(voiceEnvGain);
    voiceEnvGain.connect(this.voiceGain);
    this.currentVoiceSource = src;
    this.currentVoiceNodeGain = voiceEnvGain;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (this.currentVoiceSource === src) {
          this.currentVoiceSource = null;
          this.currentVoiceNodeGain = null;
        }
        if (mySeq === this.voicePlaySeq) {
          this.voiceDuckActive = false;
          this.setVoicePlaying(false);
          this.syncGains();
          if (!opts?.suppressCaption) {
            this.clearActiveCaption();
          }
        }
        resolve();
      };
      const startWhen = ctx.currentTime;
      const spriteSlice =
        isSprite && pick.startMs !== undefined
          ? computeSpriteSlicePlayback(pick.startMs, pick.durationMs ?? 2400, buf.duration)
          : null;
      const effectiveDurMs = spriteSlice ? Math.ceil(spriteSlice.durSec * 1000) : decodedDurMs;
      const timer = globalThis.setTimeout(done, effectiveDurMs + 120);
      src.onended = () => {
        globalThis.clearTimeout(timer);
        done();
      };
      if (spriteSlice) {
        this.applySpriteEndFade(
          voiceEnvGain,
          startWhen,
          spriteSlice.durSec,
          spriteSlice.fadeStartOffsetSec
        );
        src.start(startWhen, spriteSlice.offsetSec, spriteSlice.durSec);
      } else {
        src.start(startWhen);
      }
      // Audio playback has now started synchronously on a running AudioContext -> sync UI animation!
      opts?.onPlaybackState?.('playing');
      if (!isCountdownLine) {
        console.info(
          `[voice] category=${category} file=${pick.file} ok=true`
        );
      }
    });

    return {
      ok: true,
      category,
      file: pick.file,
      lineId: pickKey,
      characterId: pick.characterId,
      characterName: pick.characterName,
      caption: captionText,
    };
  }

  async playTestVoice(): Promise<VoicePlayOutcome> {
    this.unlockFromGesture();
    const entries = await this.ensureVoiceManifestLoaded();
    const nonCountdown = entries.filter(
      (e) =>
        !e.category.startsWith('countdown_') &&
        !e.category.startsWith('explain_') &&
        e.category !== 'welcome_first_visit'
    );
    const spoken = nonCountdown.filter((e) => e.available);
    const pool = spoken.length > 0 ? spoken : nonCountdown;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const cat: VoiceCategory = pick?.category ?? 'taunt_start';
    return this.playVoiceLine(cat);
  }

  /**
   * Enforces strict single-line voice priority per match/race outcome:
   * rank_up / rank_down > hype_rank1 > hype_top5 > hype_pb > hype_win / roast > hype_streak
   */
  triggerResultVoice(params: ResultVoiceParams): void {
    this.preloadAfterFirstRace();
    const resolved = resolveResultVoicePriority(params);
    if (!resolved) return;
    const opts = {
      ...(resolved.promotedTier ? { promotedTier: resolved.promotedTier } : {}),
      ...(params.captionOverride ? { captionOverride: params.captionOverride } : {}),
      ...(params.lossDeckKey ? { lossDeckContextKey: params.lossDeckKey } : {}),
    };
    void this.playVoiceLine(resolved.category, Object.keys(opts).length > 0 ? opts : undefined);
  }

  /**
   * Sequenced post-match/post-race audio:
   * 1. Stop lobby music & play result sting ('win' | 'lose' | 'pb') to completion
   * 2. Wait 300ms pause after the sting finishes
   * 3. Play single highest-priority voice line (music ducked to 20%)
   * 4. Fade calm lobby music back in smoothly once voice concludes
   */
  async playResultAudioSequence(params: {
    sting?: 'win' | 'lose' | 'pb' | null | undefined;
    voice: ResultVoiceParams;
    gapMs?: number | undefined;
    resumeLobbyAfter?: boolean | undefined;
  }): Promise<{ stingPlayed: boolean; voiceOutcome: VoicePlayOutcome | null }> {
    const seqToken = ++this.resultSeqToken;
    const gapMs = params.gapMs ?? 300;
    const resumeLobbyAfter = params.resumeLobbyAfter ?? true;

    this.preloadAfterFirstRace();
    this.setLobbyMusicWanted(false, 120);

    const resolved = resolveResultVoicePriority(params.voice);
    // Warm up the voice sprite(s) for this result category while the win/lose sting plays
    // so the announcer/roaster/hype line lands immediately after the sting with zero dead air.
    if (resolved && this.ctx && this.voiceManifest && this.mix.voiceEnabled && !this.mix.masterMuted) {
      const ctxForPrefetch = this.ctx;
      const files = new Set(
        this.voiceManifest
          .filter((e) => e.category === resolved.category && e.available)
          .map((e) => e.file)
      );
      for (const file of files) {
        if (!this.voiceBuffers.has(file)) {
          void this.fetchDecodeBuffer(ctxForPrefetch, file, false)
            .then((res) => {
              if (res.buffer) this.voiceBuffers.set(file, res.buffer);
            })
            .catch(() => undefined);
        }
      }
    }

    let stingPlayed = false;
    let scheduledVoiceAtSec: number | null = null;
    if (params.sting && this.isMusicAudible()) {
      const ctxBefore = this.ctx;
      const stingBuf = this.musicBuffers.get(params.sting);
      if (ctxBefore && stingBuf && stingBuf.duration > 0) {
        const plan = computeResultAudioSchedule({
          ctxCurrentTimeSec: ctxBefore.currentTime,
          stingDurationSec: stingBuf.duration,
          pauseSec: gapMs / 1000,
        });
        scheduledVoiceAtSec = plan.voiceAtSec;
      }
      await this.playMusicJingle(params.sting);
      stingPlayed = true;
    }
    if (seqToken !== this.resultSeqToken) {
      return { stingPlayed, voiceOutcome: null };
    }

    if (scheduledVoiceAtSec !== null && this.ctx && this.ctx.currentTime > 0) {
      const remainMs = Math.max(0, Math.round((scheduledVoiceAtSec - this.ctx.currentTime) * 1000));
      await waitMs(Math.max(gapMs, remainMs));
    } else {
      await waitMs(gapMs);
    }
    if (seqToken !== this.resultSeqToken) {
      return { stingPlayed, voiceOutcome: null };
    }

    let voiceOutcome: VoicePlayOutcome | null = null;
    if (resolved) {
      const opts = {
        ...(resolved.promotedTier ? { promotedTier: resolved.promotedTier } : {}),
        ...(params.voice.captionOverride
          ? { captionOverride: params.voice.captionOverride }
          : {}),
        ...(params.voice.lossDeckKey
          ? { lossDeckContextKey: params.voice.lossDeckKey }
          : {}),
      };
      voiceOutcome = await this.playVoiceLine(
        resolved.category,
        Object.keys(opts).length > 0 ? opts : undefined
      );
    }

    if (seqToken === this.resultSeqToken && resumeLobbyAfter) {
      this.setLobbyMusicWanted(true, 650);
    }

    return { stingPlayed, voiceOutcome };
  }
}

export const soundEngine = new SoundEngine();
