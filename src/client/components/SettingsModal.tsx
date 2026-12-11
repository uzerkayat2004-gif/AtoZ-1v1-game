import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Cloud,
  Copy,
  Flag,
  Home,
  Lock,
  Moon,
  Music,
  Palette,
  Play,
  RefreshCw,
  Square,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { APP_VERSION } from '../../shared/config';
import { getCountryByCode } from '../../shared/countries';
import {
  getKeyboardSkinStatuses,
  resolveActiveKeyboardSkin,
} from '../../shared/keyboardSkins';
import {
  DEFAULT_MUSIC_TRACK_ID,
  formatTrackDuration,
  MUSIC_TRACKS,
  type MusicTrackId,
  type PlayableMusicTrackId,
} from '../../shared/musicTracks';
import type {
  AudioProfile,
  GameSettings,
  PlayerProfile,
  ThemeMode,
} from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { formatShortBuildId, getCurrentBuildId } from '../engine/appUpdater';
import { soundEngine } from '../engine/soundEngine';
import { CountryFlag } from './CountryFlag';

type SettingsModalProps = {
  open: boolean;
  onClose: () => void;
  onHome?: (() => void) | undefined;
  theme: ThemeMode;
  onToggleTheme: () => void;
  audioProfile: AudioProfile;
  onChangeAudio: (audio: AudioProfile) => void;
  settings: GameSettings;
  onUpdateSetting: <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => void;
  onSelectMusicTrack?: ((trackId: MusicTrackId) => void) | undefined;
  profile: PlayerProfile | null;
  onUpdatePlayerName?: ((rawName: string) => Promise<void>) | undefined;
  onOpenCountryPicker: () => void;
  onToggleShowRankFlair?: ((next: boolean) => void) | undefined;
  onToggleChallengeLeadAlerts?: ((next: boolean) => void) | undefined;
  onRestoreSyncedProfile?: ((res: { profile: PlayerProfile; settings?: Partial<GameSettings> | undefined }) => void) | undefined;
  updateAvailable?: boolean | undefined;
  applyingUpdate?: boolean | undefined;
  onCheckForUpdates?: (() => Promise<boolean>) | undefined;
  onApplyAppUpdate?: (() => void) | undefined;
};

const AUDIO_OPTIONS: Array<{ value: AudioProfile; label: string }> = [
  { value: 'thock', label: 'Thock' },
  { value: 'clicky', label: 'Clicky' },
  { value: 'synth', label: 'Synth' },
  { value: 'mute', label: 'Mute' },
];

function CreamySwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/5"
    >
      <span className="text-sm font-semibold text-ink">{label}</span>
      <span className={`creamy-toggle ${checked ? 'creamy-toggle-on' : 'creamy-toggle-off'}`}>
        <span className="creamy-toggle-knob" />
      </span>
    </button>
  );
}

function VolumeRow({
  label,
  value,
  disabled,
  onChange,
  sliderTestId,
}: {
  label: string;
  value: number;
  disabled?: boolean | undefined;
  onChange: (next: number) => void;
  sliderTestId?: string | undefined;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="w-24 shrink-0 text-xs font-bold text-ink-2">{label}</span>
      <input
        type="range"
        aria-label={label}
        data-testid={sliderTestId}
        min={0}
        max={100}
        disabled={disabled}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="h-1.5 flex-1 cursor-pointer accent-[var(--color-accent)] disabled:opacity-45"
      />
      <span className="w-9 text-right font-mono text-[11px] font-bold text-ink-3">
        {Math.round(value * 100)}%
      </span>
    </div>
  );
}

export function SettingsModal({
  open,
  onClose,
  onHome,
  theme,
  onToggleTheme,
  audioProfile,
  onChangeAudio,
  settings,
  onUpdateSetting,
  onSelectMusicTrack,
  profile,
  onUpdatePlayerName,
  onOpenCountryPicker,
  onToggleShowRankFlair,
  onToggleChallengeLeadAlerts,
  onRestoreSyncedProfile,
  updateAvailable = false,
  applyingUpdate = false,
  onCheckForUpdates,
  onApplyAppUpdate,
}: SettingsModalProps) {
  const [testingVoice, setTestingVoice] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckMsg, setUpdateCheckMsg] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [syncCode, setSyncCode] = useState<string | null>(null);
  const [syncSaving, setSyncSaving] = useState(false);
  const [syncCopied, setSyncCopied] = useState(false);
  const [restoreInput, setRestoreInput] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [previewTrackId, setPreviewTrackId] = useState<PlayableMusicTrackId | null>(() =>
    soundEngine.getPreviewTrackId()
  );

  const skinStatuses = getKeyboardSkinStatuses(profile);
  const activeSkinId = resolveActiveKeyboardSkin(settings.keyboardSkin, profile);

  const handleSaveSync = async () => {
    setSyncSaving(true);
    setSyncFeedback(null);
    const res = await apiClient.saveCrossDeviceSync(settings);
    setSyncSaving(false);
    if (res.ok && res.syncCode) {
      setSyncCode(res.syncCode);
      setSyncFeedback({ ok: true, msg: 'Profile backed up! Enter this code on any other device.' });
    } else {
      setSyncFeedback({ ok: false, msg: res.error ?? 'Could not save sync code.' });
    }
  };

  const handleCopySyncCode = async () => {
    if (!syncCode) return;
    try {
      await navigator.clipboard.writeText(syncCode);
      setSyncCopied(true);
      window.setTimeout(() => setSyncCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRestoreSync = async () => {
    const clean = restoreInput.trim();
    if (!clean || restoring) return;
    setRestoring(true);
    setSyncFeedback(null);
    const res = await apiClient.restoreCrossDeviceSync(clean);
    setRestoring(false);
    if (res.ok && res.profile) {
      onRestoreSyncedProfile?.({ profile: res.profile, settings: res.settings });
      setRestoreInput('');
      setSyncFeedback({ ok: true, msg: `Restored ${res.profile.username}'s profile & stats!` });
    } else {
      setSyncFeedback({ ok: false, msg: res.error ?? 'No profile found for that code.' });
    }
  };

  useEffect(() => {
    return soundEngine.subscribePreviewTrack(setPreviewTrackId);
  }, []);

  useEffect(() => {
    if (!open && previewTrackId !== null) {
      soundEngine.stopMusicPreview(true);
    }
  }, [open, previewTrackId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        soundEngine.stopMusicPreview(true);
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const country = getCountryByCode(profile?.countryCode);
  const selectedTrackId: MusicTrackId =
    settings.musicEnabled === false
      ? 'off'
      : settings.musicTrackId ?? DEFAULT_MUSIC_TRACK_ID;

  const handleClose = () => {
    setNameDraft(null);
    soundEngine.stopMusicPreview(true);
    onClose();
  };

  const handleGoHome = () => {
    setNameDraft(null);
    soundEngine.stopMusicPreview(true);
    (onHome ?? onClose)();
  };

  const handleSelectTrack = (trackId: MusicTrackId) => {
    soundEngine.unlockFromGesture();
    if (previewTrackId !== null) {
      soundEngine.stopMusicPreview(false);
    }
    if (onSelectMusicTrack) {
      onSelectMusicTrack(trackId);
      return;
    }
    onUpdateSetting('musicTrackId', trackId);
    onUpdateSetting('musicEnabled', trackId !== 'off');
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    setTestResult(null);
    try {
      const res = await soundEngine.playTestVoice();
      if (res.ok) {
        setTestResult(res.caption ? `Playing: "${res.caption}"` : 'Playing sample line');
      } else {
        setTestResult(`Blocked: ${res.error ?? 'Check voice toggle'}`);
      }
    } finally {
      setTestingVoice(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div className="glass-bezel max-h-[90dvh] w-full max-w-md overflow-y-auto">
        <div className="glass-chamber space-y-3.5 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleClose}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Back"
                data-testid="nav-back-btn"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={handleGoHome}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Home"
                data-testid="nav-home-btn"
              >
                <Home className="h-3.5 w-3.5" />
                Home
              </button>
            </div>
            <h2 className="text-base font-extrabold text-ink">Settings</h2>
            <button
              type="button"
              onClick={handleClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-2.5">
            {profile && onUpdatePlayerName && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = (nameDraft ?? profile.username ?? '').trim();
                  if (!clean || savingName) return;
                  setSavingName(true);
                  void onUpdatePlayerName(clean)
                    .then(() => setNameDraft(null))
                    .finally(() => setSavingName(false));
                }}
                className="flex items-center justify-between gap-2 rounded-xl border border-line px-3 py-2"
              >
                <label
                  htmlFor="settings-player-name-input"
                  className="shrink-0 text-sm font-semibold text-ink"
                >
                  Player Name
                </label>
                <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5">
                  <input
                    id="settings-player-name-input"
                    data-testid="settings-player-name-input"
                    type="text"
                    maxLength={20}
                    value={nameDraft ?? profile.username}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Player"
                    className="subtile w-full max-w-[160px] rounded-lg px-2.5 py-1 text-xs font-bold text-ink"
                  />
                  <button
                    type="submit"
                    disabled={savingName || !(nameDraft ?? profile.username).trim()}
                    data-testid="settings-player-name-save-btn"
                    className="btn btn-secondary btn-sm shrink-0"
                  >
                    {savingName ? '...' : 'Save'}
                  </button>
                </div>
              </form>
            )}

            <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
              <span className="text-sm font-semibold text-ink">Appearance</span>
              <button type="button" onClick={onToggleTheme} className="btn btn-secondary btn-sm">
                {theme === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    Light
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    Dark
                  </>
                )}
              </button>
            </div>

            {profile && (
              <div className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Flag className="h-3.5 w-3.5 text-accent" />
                  Country Flag
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCountryPicker();
                  }}
                  className="btn btn-secondary btn-sm"
                >
                  <CountryFlag code={country.code} size="inline" />
                  <span>{country.name}</span>
                </button>
              </div>
            )}

            <div className="space-y-2 rounded-xl border border-line p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-3">
                  {settings.masterMuted ? (
                    <VolumeX className="h-3.5 w-3.5 text-danger" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  Audio Mixer
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateSetting('masterMuted', !settings.masterMuted)}
                  className={`cursor-pointer rounded-lg px-2 py-0.5 font-mono text-[11px] font-bold ${
                    settings.masterMuted
                      ? 'bg-danger/15 text-danger'
                      : 'bg-black/5 text-ink-2 dark:bg-white/8'
                  }`}
                >
                  {settings.masterMuted ? 'Muted' : 'Mute All'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {AUDIO_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      soundEngine.unlockFromGesture();
                      onChangeAudio(opt.value);
                      if (opt.value !== 'mute') {
                        soundEngine.playKeyHit(0, opt.value);
                      }
                    }}
                    className={`cursor-pointer rounded-lg py-1.5 text-xs font-bold transition ${
                      audioProfile === opt.value
                        ? 'bg-accent text-[var(--color-accent-ink)]'
                        : 'bg-black/5 text-ink-2 hover:text-ink dark:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                <VolumeRow
                  label="SFX"
                  value={settings.sfxVolume}
                  disabled={settings.masterMuted}
                  sliderTestId="settings-sfx-volume-slider"
                  onChange={(v) => onUpdateSetting('sfxVolume', v)}
                />
                <VolumeRow
                  label="Voice"
                  value={settings.voiceVolume}
                  disabled={settings.masterMuted || !settings.voiceEnabled}
                  sliderTestId="settings-voice-volume-slider"
                  onChange={(v) => onUpdateSetting('voiceVolume', v)}
                />
              </div>

              <div className="space-y-1 border-t border-line pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-ink-2">Audio offset</span>
                  <div className="flex items-center gap-2">
                    <span
                      data-testid="audio-offset-value"
                      className="font-mono text-[11px] font-bold text-ink"
                    >
                      {settings.audioOffsetMs > 0 ? `+${settings.audioOffsetMs}` : settings.audioOffsetMs} ms
                    </span>
                    {settings.audioOffsetMs !== 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateSetting('audioOffsetMs', 0)}
                        className="cursor-pointer rounded bg-black/5 px-1.5 py-0.5 text-[10px] font-bold text-ink-3 hover:text-ink dark:bg-white/8"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Audio offset"
                  data-testid="audio-offset-slider"
                  min={-300}
                  max={300}
                  step={10}
                  value={settings.audioOffsetMs}
                  onChange={(e) => onUpdateSetting('audioOffsetMs', Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-[var(--color-accent)]"
                />
                <div className="flex justify-between font-mono text-[10px] text-ink-3">
                  <span>-300 ms</span>
                  <span>0 ms</span>
                  <span>+300 ms</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingVoice}
                  onClick={() => void handleTestVoice()}
                  className="btn btn-secondary btn-sm"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {testingVoice ? 'Playing...' : 'Test voice'}
                </button>
                {testResult && (
                  <span className="truncate font-mono text-[11px] font-semibold text-ink-2">
                    {testResult}
                  </span>
                )}
              </div>
            </div>

            <div
              className="space-y-2.5 rounded-xl border border-line p-3"
              data-testid="settings-music-section"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-3">
                  <Music className="h-3.5 w-3.5 text-accent" />
                  Music
                </span>
                <span className="font-mono text-[11px] font-bold text-ink-3">
                  {settings.masterMuted
                    ? 'Muted (Master)'
                    : selectedTrackId === 'off'
                      ? 'Off'
                      : MUSIC_TRACKS.find((t) => t.id === selectedTrackId)?.name ?? 'Chill Lo-Fi'}
                </span>
              </div>

              <div className="space-y-1.5" role="radiogroup" aria-label="Background music track">
                {MUSIC_TRACKS.map((track) => {
                  const isSelected = selectedTrackId === track.id;
                  const isPreviewing = previewTrackId === track.id;
                  return (
                    <div
                      key={track.id}
                      data-testid={`music-track-row-${track.id}`}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                        isSelected
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10'
                          : 'border-line bg-black/3 hover:bg-black/6 dark:bg-white/4 dark:hover:bg-white/8'
                      }`}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-testid={`music-track-select-${track.id}`}
                        onClick={() => handleSelectTrack(track.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            isSelected
                              ? 'border-[var(--color-accent)] bg-accent text-[var(--color-accent-ink)]'
                              : 'border-line'
                          }`}
                        >
                          {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-extrabold text-ink">
                              {track.name}
                            </span>
                            <span className="rounded-md bg-black/8 px-1.5 py-0.5 text-[10px] font-bold text-ink-2 dark:bg-white/10">
                              {track.mood}
                            </span>
                            <span className="font-mono text-[10px] font-semibold text-ink-3">
                              {formatTrackDuration(track.durationSec)}
                            </span>
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid={`music-preview-btn-${track.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isPreviewing) {
                            soundEngine.stopMusicPreview(true);
                          } else {
                            void soundEngine.previewMusicTrack(track.id);
                          }
                        }}
                        disabled={settings.masterMuted}
                        aria-label={isPreviewing ? `Stop ${track.name} preview` : `Preview ${track.name} for 10s`}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                          isPreviewing
                            ? 'bg-accent text-[var(--color-accent-ink)]'
                            : 'bg-black/8 text-ink-2 hover:text-ink dark:bg-white/10'
                        }`}
                      >
                        {isPreviewing ? (
                          <>
                            <Square className="h-2.5 w-2.5 fill-current" />
                            Stop
                          </>
                        ) : (
                          <>
                            <Play className="h-2.5 w-2.5 fill-current" />
                            Play
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}

                <div
                  data-testid="music-track-row-off"
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                    selectedTrackId === 'off'
                      ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/10'
                      : 'border-line bg-black/3 hover:bg-black/6 dark:bg-white/4 dark:hover:bg-white/8'
                  }`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedTrackId === 'off'}
                    data-testid="music-track-select-off"
                    onClick={() => handleSelectTrack('off')}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        selectedTrackId === 'off'
                          ? 'border-[var(--color-accent)] bg-accent text-[var(--color-accent-ink)]'
                          : 'border-line'
                      }`}
                    >
                      {selectedTrackId === 'off' && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="text-xs font-extrabold text-ink">Off</span>
                      <span className="ml-2 text-[11px] font-medium text-ink-3">
                        Silence background music
                      </span>
                    </span>
                  </button>
                </div>
              </div>

              <div className="border-t border-line pt-2">
                <VolumeRow
                  label="Music Volume"
                  value={settings.musicVolume}
                  disabled={settings.masterMuted || selectedTrackId === 'off'}
                  sliderTestId="settings-music-volume-slider"
                  onChange={(v) => onUpdateSetting('musicVolume', v)}
                />
              </div>

              <div className="space-y-0.5 rounded-xl bg-black/3 px-1 py-0.5 dark:bg-white/4">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.battleMusicInMatches)}
                  data-testid="settings-battle-music-toggle"
                  onClick={() =>
                    onUpdateSetting('battleMusicInMatches', !settings.battleMusicInMatches)
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-left transition hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span className="text-sm font-semibold text-ink">Battle Mode in matches</span>
                  <span
                    className={`creamy-toggle ${
                      settings.battleMusicInMatches ? 'creamy-toggle-on' : 'creamy-toggle-off'
                    }`}
                  >
                    <span className="creamy-toggle-knob" />
                  </span>
                </button>
                <p className="px-2 pb-1 text-[11px] font-medium text-ink-3">
                  Plays fast 148 BPM Battle Mode during typing races (off by default for focus).
                </p>
              </div>
            </div>

            <div className="space-y-1 rounded-xl border border-line p-2">
              <CreamySwitch
                label="Voice lines"
                checked={settings.voiceEnabled}
                onChange={(v) => onUpdateSetting('voiceEnabled', v)}
              />
              <CreamySwitch
                label="Voice captions"
                checked={settings.captionsEnabled}
                onChange={(v) => onUpdateSetting('captionsEnabled', v)}
              />
              <CreamySwitch
                label="Show solo ghost lanes"
                checked={settings.showGhosts}
                onChange={(v) => onUpdateSetting('showGhosts', v)}
              />
              <CreamySwitch
                label="Show rival progress bar in 1v1"
                checked={settings.showRivalGhost}
                onChange={(v) => onUpdateSetting('showRivalGhost', v)}
              />
              <CreamySwitch
                label="Show live accuracy & errors"
                checked={settings.showLiveStats}
                onChange={(v) => onUpdateSetting('showLiveStats', v)}
              />
              <CreamySwitch
                label="Floating letter background"
                checked={settings.showAmbientBg}
                onChange={(v) => onUpdateSetting('showAmbientBg', v)}
              />
              <CreamySwitch
                label="Touch haptics (mobile vibration)"
                checked={settings.hapticsEnabled ?? true}
                onChange={(v) => onUpdateSetting('hapticsEnabled', v)}
              />
              <div className="space-y-0.5 rounded-xl bg-black/3 px-1 py-0.5 dark:bg-white/4">
                <CreamySwitch
                  label="Practice key guide"
                  checked={Boolean(settings.practiceKeyGuide)}
                  onChange={(v) => onUpdateSetting('practiceKeyGuide', v)}
                />
                <p className="px-2 pb-1 text-[11px] font-medium text-ink-3">
                  Practice only (off in all scored play). Runs with it on never save scores, ghosts, PBs, or Career stats.
                </p>
              </div>
              {profile && onToggleShowRankFlair && (
                <CreamySwitch
                  label="Show my rank as flair"
                  checked={profile.showRankFlair !== false}
                  onChange={(v) => onToggleShowRankFlair(v)}
                />
              )}
              {profile && onToggleChallengeLeadAlerts && (
                <div className="space-y-0.5 rounded-xl bg-black/3 px-1 py-0.5 dark:bg-white/4">
                  <CreamySwitch
                    label="Challenge lead alerts"
                    checked={profile.challengeLeadAlerts !== false}
                    onChange={(v) => onToggleChallengeLeadAlerts(v)}
                  />
                  <p className="px-2 pb-1 text-[11px] font-medium text-ink-3">
                    Notify me in-app when someone takes #1 on my challenge.
                  </p>
                </div>
              )}
            </div>

            {/* Unlockable Keyboard Skins */}
            <div className="space-y-2 rounded-2xl border border-line p-3" data-testid="settings-keyboard-skins">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
                  <Palette className="h-3.5 w-3.5 text-accent" />
                  Keyboard Skins
                </span>
                <span className="font-mono text-[10px] font-bold text-ink-3">
                  {skinStatuses.filter((s) => s.unlocked).length}/{skinStatuses.length} unlocked
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {skinStatuses.map((skin) => {
                  const selected = activeSkinId === skin.id;
                  return (
                    <button
                      key={skin.id}
                      type="button"
                      disabled={!skin.unlocked}
                      onClick={() => onUpdateSetting('keyboardSkin', skin.id)}
                      data-testid={`kb-skin-${skin.id}`}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition ${
                        selected
                          ? 'border-accent bg-accent/10 ring-1 ring-accent/35'
                          : skin.unlocked
                            ? 'cursor-pointer border-line bg-white/70 hover:border-accent/50 dark:bg-white/5'
                            : 'cursor-not-allowed border-line/70 bg-black/3 opacity-60 dark:bg-white/3'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="flex items-center gap-1">
                          {skin.swatches.map((hex, idx) => (
                            <span
                              key={`${skin.id}-${idx}`}
                              className="h-3.5 w-3.5 rounded-full border border-black/15"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                        {selected ? (
                          <Check className="h-3.5 w-3.5 text-accent" />
                        ) : !skin.unlocked ? (
                          <Lock className="h-3 w-3 text-ink-3" />
                        ) : null}
                      </div>
                      <div className="text-xs font-extrabold text-ink">{skin.name}</div>
                      <div className="text-[10px] font-semibold leading-tight text-ink-3">
                        {skin.unlocked ? skin.tagline : skin.unlockHint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cross-Device Guest Sync Code */}
            <div className="space-y-2.5 rounded-2xl border border-line p-3" data-testid="settings-cross-device-sync">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
                  <Cloud className="h-3.5 w-3.5 text-accent" />
                  Cross-Device Sync
                </span>
                <span className="font-mono text-[10px] font-bold text-ink-3">No password needed</span>
              </div>
              <p className="text-[11px] font-medium leading-relaxed text-ink-2">
                Save your Elo, streaks, freezes, PBs, and skins to a short code to sync between phone and desktop.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={syncSaving}
                  onClick={() => void handleSaveSync()}
                  data-testid="sync-save-btn"
                  className="btn btn-secondary btn-sm"
                >
                  {syncSaving ? 'Saving...' : syncCode ? 'Update Cloud Backup' : 'Save & Get Sync Code'}
                </button>
                {syncCode && (
                  <button
                    type="button"
                    onClick={() => void handleCopySyncCode()}
                    data-testid="sync-code-copy-btn"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/12 px-3 py-1.5 font-mono text-xs font-extrabold tracking-wider text-accent"
                  >
                    <span>{syncCode}</span>
                    {syncCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={restoreInput}
                  onChange={(e) => setRestoreInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (XXXX-XXXX)"
                  maxLength={12}
                  data-testid="sync-restore-input"
                  className="w-full min-w-0 flex-1 rounded-xl border border-line bg-[var(--color-well)] px-3 py-1.5 font-mono text-xs font-bold tracking-wider text-ink uppercase"
                />
                <button
                  type="button"
                  disabled={restoring || restoreInput.trim().length < 8}
                  onClick={() => void handleRestoreSync()}
                  data-testid="sync-restore-btn"
                  className="btn btn-primary btn-sm shrink-0"
                >
                  {restoring ? 'Restoring...' : 'Restore'}
                </button>
              </div>
              {syncFeedback && (
                <p
                  className={`text-[11px] font-bold ${
                    syncFeedback.ok ? 'text-win' : 'text-danger'
                  }`}
                  data-testid="sync-feedback-msg"
                >
                  {syncFeedback.msg}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-line pt-2.5 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span
                className="font-mono text-[10px] font-bold text-ink-3"
                data-testid="app-version-label"
              >
                AtoZ 1v1 · v{APP_VERSION}
                {onCheckForUpdates ? ` (${formatShortBuildId(getCurrentBuildId())})` : ''}
              </span>
              {updateAvailable && onApplyAppUpdate ? (
                <button
                  type="button"
                  disabled={applyingUpdate}
                  onClick={onApplyAppUpdate}
                  data-testid="settings-restart-update-btn"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[var(--color-accent-ink)] shadow-xs transition hover:brightness-110"
                >
                  <RefreshCw className={`h-3 w-3 ${applyingUpdate ? 'animate-spin' : ''}`} />
                  {applyingUpdate ? 'Restarting...' : 'Update Ready · Restart'}
                </button>
              ) : onCheckForUpdates ? (
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={() => {
                    setCheckingUpdate(true);
                    setUpdateCheckMsg(null);
                    void onCheckForUpdates()
                      .then((found) => {
                        setUpdateCheckMsg(
                          found
                            ? 'New update downloaded! Tap Restart to upgrade.'
                            : 'You are on the latest version.'
                        );
                      })
                      .catch(() => setUpdateCheckMsg('Could not check for updates right now.'))
                      .finally(() => setCheckingUpdate(false));
                  }}
                  data-testid="settings-check-update-btn"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-black/4 px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2 transition hover:border-accent hover:text-accent dark:bg-white/6"
                >
                  <RefreshCw className={`h-2.5 w-2.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {checkingUpdate ? 'Checking...' : 'Check for updates'}
                </button>
              ) : null}
            </div>
            {updateCheckMsg && (
              <div
                className="font-mono text-[10px] font-bold text-accent"
                data-testid="settings-update-status-msg"
              >
                {updateCheckMsg}
              </div>
            )}
            <div
              className="text-[10px] font-medium text-ink-3"
              data-testid="audio-credits-label"
            >
              Voices, SFX &amp; featured music powered by ElevenLabs · Additional tracks CC0 1.0
            </div>
            <div className="flex items-center justify-center gap-3 pt-0.5 text-[10px] font-semibold text-ink-3">
              <a
                href="/privacy.html"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-ink-3/40 hover:text-ink"
              >
                Privacy Policy
              </a>
              <span>·</span>
              <a
                href="/terms.html"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-ink-3/40 hover:text-ink"
              >
                Terms of Service
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
