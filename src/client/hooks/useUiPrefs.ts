import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_MUSIC_TRACK_ID,
  isPlayableMusicTrackId,
  isValidMusicTrackId,
  type MusicTrackId,
} from '../../shared/musicTracks';
import type {
  AudioProfile,
  GameSettings,
  KeyLayoutMode,
  PlayerProfile,
  ThemeMode,
} from '../../shared/types';
import { soundEngine } from '../engine/soundEngine';
import { applyThemeClass } from '../utils/theme';

export { applyThemeClass };

const KEYS = {
  theme: 'atoz:ui:theme',
  audio: 'atoz:ui:audio',
  layout: 'atoz:ui:layout',
  settings: 'atoz:ui:settings',
  firstRaceHintSeen: 'atoz:ui:hintSeen',
  musicDefaultV8: 'atoz:ui:musicDefaultV8',
  lastPlayableMusicTrack: 'atoz:ui:lastPlayableMusicTrack',
  musicSavedLocally: 'atoz:ui:musicSavedLocally',
};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors in restricted webviews
  }
}

function detectDefaultTheme(): ThemeMode {
  const saved = readStorage(KEYS.theme);
  if (saved === 'light' || saved === 'dark') return saved;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function detectDefaultLayout(): KeyLayoutMode {
  return 'qwerty-3d';
}

function detectDefaultAudio(): AudioProfile {
  const saved = readStorage(KEYS.audio);
  if (saved === 'thock' || saved === 'clicky' || saved === 'synth' || saved === 'mute') {
    return saved;
  }
  return 'thock';
}

export const DEFAULT_SETTINGS: GameSettings = {
  showAmbientBg: true,
  showRivalGhost: true,
  showGhosts: true,
  keyUpSound: false,
  showLiveStats: true,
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
  practiceKeyGuide: false,
  hapticsEnabled: true,
  showFeedbackBot: true,
};

function detectDefaultSettings(): GameSettings {
  const saved = readStorage(KEYS.settings);
  if (!saved) {
    writeStorage(KEYS.musicDefaultV8, '1');
    return DEFAULT_SETTINGS;
  }
  try {
    const parsed = JSON.parse(saved) as Partial<GameSettings>;
    const merged: GameSettings = { ...DEFAULT_SETTINGS, ...parsed };
    merged.musicTrackId = isValidMusicTrackId(parsed.musicTrackId)
      ? parsed.musicTrackId
      : DEFAULT_MUSIC_TRACK_ID;
    merged.battleMusicInMatches = Boolean(parsed.battleMusicInMatches);
    if (merged.musicTrackId === 'off') {
      merged.musicEnabled = false;
    }
    if (readStorage(KEYS.musicDefaultV8) !== '1') {
      if (typeof parsed.musicVolume !== 'number' || Math.abs(parsed.musicVolume - 0.75) < 0.01) {
        merged.musicVolume = 0.35;
        writeStorage(KEYS.settings, JSON.stringify(merged));
      }
      writeStorage(KEYS.musicDefaultV8, '1');
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useUiPrefs() {
  const [theme, setThemeState] = useState<ThemeMode>(detectDefaultTheme);
  const [audioProfile, setAudioProfileState] = useState<AudioProfile>(detectDefaultAudio);
  const [keyLayout, setKeyLayoutState] = useState<KeyLayoutMode>(detectDefaultLayout);
  const [settings, setSettingsState] = useState<GameSettings>(detectDefaultSettings);
  const [firstRaceHintSeen, setFirstRaceHintSeen] = useState<boolean>(
    () => readStorage(KEYS.firstRaceHintSeen) === '1'
  );

  useEffect(() => {
    applyThemeClass(theme);
    writeStorage(KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    soundEngine.configureMix({
      sfxVolume: settings.sfxVolume,
      voiceVolume: settings.voiceVolume,
      musicVolume: settings.musicVolume,
      musicEnabled: settings.musicEnabled,
      musicTrackId: settings.musicTrackId,
      battleMusicInMatches: settings.battleMusicInMatches,
      masterMuted: settings.masterMuted,
      voiceEnabled: settings.voiceEnabled,
      captionsEnabled: settings.captionsEnabled,
      audioOffsetMs: settings.audioOffsetMs,
    });
  }, [
    settings.audioOffsetMs,
    settings.battleMusicInMatches,
    settings.captionsEnabled,
    settings.masterMuted,
    settings.musicEnabled,
    settings.musicTrackId,
    settings.musicVolume,
    settings.sfxVolume,
    settings.voiceEnabled,
    settings.voiceVolume,
  ]);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setAudioProfile = useCallback((audio: AudioProfile) => {
    setAudioProfileState(audio);
    writeStorage(KEYS.audio, audio);
  }, []);

  const setKeyLayout = useCallback((layout: KeyLayoutMode) => {
    setKeyLayoutState(layout);
    writeStorage(KEYS.layout, layout);
  }, []);

  const updateSetting = useCallback(
    <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
      if (
        key === 'musicEnabled' ||
        key === 'musicVolume' ||
        key === 'musicTrackId' ||
        key === 'battleMusicInMatches' ||
        key === 'masterMuted'
      ) {
        writeStorage(KEYS.musicSavedLocally, '1');
      }
      setSettingsState((prev) => {
        const next = { ...prev, [key]: value };
        writeStorage(KEYS.settings, JSON.stringify(next));
        return next;
      });
    },
    []
  );

  const selectMusicTrack = useCallback((trackId: MusicTrackId) => {
    writeStorage(KEYS.musicSavedLocally, '1');
    const isOff = trackId === 'off';
    if (!isOff && isPlayableMusicTrackId(trackId)) {
      writeStorage(KEYS.lastPlayableMusicTrack, trackId);
    }
    setSettingsState((prev) => {
      const next: GameSettings = {
        ...prev,
        musicTrackId: trackId,
        musicEnabled: !isOff,
        musicVolume: !isOff && prev.musicVolume <= 0.01 ? 0.35 : prev.musicVolume,
      };
      writeStorage(KEYS.settings, JSON.stringify(next));
      return next;
    });
  }, []);

  const toggleMusic = useCallback(() => {
    writeStorage(KEYS.musicSavedLocally, '1');
    setSettingsState((prev) => {
      const currentlyOn = prev.musicEnabled && prev.musicTrackId !== 'off';
      const nextEnabled = !currentlyOn;
      let nextTrackId: MusicTrackId = isValidMusicTrackId(prev.musicTrackId)
        ? prev.musicTrackId
        : DEFAULT_MUSIC_TRACK_ID;
      if (currentlyOn && nextTrackId !== 'off' && isPlayableMusicTrackId(nextTrackId)) {
        writeStorage(KEYS.lastPlayableMusicTrack, nextTrackId);
      }
      if (nextEnabled && nextTrackId === 'off') {
        const savedPlayable = readStorage(KEYS.lastPlayableMusicTrack);
        nextTrackId = isPlayableMusicTrackId(savedPlayable)
          ? savedPlayable
          : DEFAULT_MUSIC_TRACK_ID;
      }
      const next: GameSettings = {
        ...prev,
        musicEnabled: nextEnabled,
        musicTrackId: nextTrackId,
        musicVolume: nextEnabled && prev.musicVolume <= 0.01 ? 0.35 : prev.musicVolume,
      };
      writeStorage(KEYS.settings, JSON.stringify(next));
      return next;
    });
  }, []);

  const hydrateServerMusicPrefs = useCallback((profile: PlayerProfile | null | undefined) => {
    if (!profile) return;
    if (readStorage(KEYS.musicSavedLocally) === '1') return;
    const hasServerPrefs =
      profile.musicTrackId !== undefined ||
      profile.musicVolume !== undefined ||
      profile.musicEnabled !== undefined ||
      profile.battleMusicInMatches !== undefined;
    if (!hasServerPrefs) return;

    setSettingsState((prev) => {
      const nextTrack = isValidMusicTrackId(profile.musicTrackId)
        ? profile.musicTrackId
        : prev.musicTrackId ?? DEFAULT_MUSIC_TRACK_ID;
      const nextEnabled =
        nextTrack === 'off' ? false : (profile.musicEnabled ?? prev.musicEnabled);
      const nextVol =
        typeof profile.musicVolume === 'number' && Number.isFinite(profile.musicVolume)
          ? Math.max(0, Math.min(1, profile.musicVolume))
          : prev.musicVolume;
      const nextBattle = profile.battleMusicInMatches ?? prev.battleMusicInMatches ?? false;
      const next: GameSettings = {
        ...prev,
        musicTrackId: nextTrack,
        musicEnabled: nextEnabled,
        musicVolume: nextVol,
        battleMusicInMatches: nextBattle,
      };
      writeStorage(KEYS.settings, JSON.stringify(next));
      return next;
    });
  }, []);

  const dismissFirstRaceHint = useCallback(() => {
    setFirstRaceHintSeen(true);
    writeStorage(KEYS.firstRaceHintSeen, '1');
  }, []);

  return {
    theme,
    toggleTheme,
    audioProfile,
    setAudioProfile,
    keyLayout,
    setKeyLayout,
    settings,
    updateSetting,
    selectMusicTrack,
    toggleMusic,
    hydrateServerMusicPrefs,
    firstRaceHintSeen,
    dismissFirstRaceHint,
  };
}
