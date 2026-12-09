import { Music, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '../engine/soundEngine';

type TopAudioControlsProps = {
  musicEnabled: boolean;
  onToggleMusic: () => void;
  soundMuted: boolean;
  onToggleSound: () => void;
  compact?: boolean | undefined;
};

/**
 * Always-visible Sound + Music note toggle pair rendered in the app's own top bar
 * across every screen (Home, Arena, Result, Custom Challenge, Archive).
 */
export function TopAudioControls({
  musicEnabled,
  onToggleMusic,
  soundMuted,
  onToggleSound,
  compact = false,
}: TopAudioControlsProps) {
  const musicActive = musicEnabled && !soundMuted;
  return (
    <div
      className="inline-flex shrink-0 items-center gap-1"
      data-testid="topbar-audio-controls"
    >
      <button
        type="button"
        onClick={() => {
          soundEngine.unlockFromGesture();
          onToggleSound();
        }}
        className={`btn btn-ghost btn-sm ${compact ? 'px-1.5' : 'px-2'} ${
          soundMuted ? 'text-ink-3 opacity-70' : 'text-ink'
        }`}
        aria-label={soundMuted ? 'Unmute sound' : 'Mute sound'}
        aria-pressed={!soundMuted}
        title={soundMuted ? 'Sound off (click to unmute)' : 'Sound on (click to mute)'}
        data-testid="topbar-sound-toggle"
      >
        {soundMuted ? <VolumeX className="h-4 w-4 text-danger" /> : <Volume2 className="h-4 w-4" />}
      </button>

      <button
        type="button"
        onClick={() => {
          soundEngine.unlockFromGesture();
          onToggleMusic();
        }}
        className={`btn btn-ghost btn-sm relative ${compact ? 'px-1.5' : 'px-2'} ${
          musicActive ? 'text-accent' : 'text-ink-3 opacity-65'
        }`}
        aria-label={musicEnabled ? 'Turn music off' : 'Turn music on'}
        aria-pressed={musicEnabled}
        title={musicEnabled ? 'Music on (click to turn off)' : 'Music off (click to turn on)'}
        data-testid="topbar-music-toggle"
      >
        <Music className="h-4 w-4" />
        {!musicEnabled && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-1/2 h-0.5 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-full bg-danger"
          />
        )}
      </button>
    </div>
  );
}
