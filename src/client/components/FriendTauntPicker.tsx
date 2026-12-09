import { Volume2 } from 'lucide-react';
import {
  CUSTOM_TAUNT_NOTE_MAX_CHARS,
  FRIEND_INTRO_TAUNTS,
  FRIEND_WIN_TAUNTS,
  sanitizeCustomTauntMessage,
} from '../../shared/taunts';
import { soundEngine } from '../engine/soundEngine';

type FriendTauntPickerProps = {
  introId: string;
  onChangeIntroId: (id: string) => void;
  winId: string;
  onChangeWinId: (id: string) => void;
  customNote: string;
  onChangeCustomNote: (note: string) => void;
  noteError: string | null;
};

export function FriendTauntPicker({
  introId,
  onChangeIntroId,
  winId,
  onChangeWinId,
  customNote,
  onChangeCustomNote,
  noteError,
}: FriendTauntPickerProps) {
  const liveNoteCheck = sanitizeCustomTauntMessage(customNote);
  const effectiveError = noteError ?? (liveNoteCheck.ok ? null : liveNoteCheck.error);

  return (
    <div
      className="subtile space-y-2 rounded-xl p-2.5 text-left"
      data-testid="friend-taunt-picker"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-ink-3">
          Trash talk (voiced)
        </span>
        <span className="text-[10px] font-semibold text-ink-3">Plays for your rival</span>
      </div>

      {/* Intro Taunt */}
      <div className="space-y-1">
        <label className="block text-[10px] font-bold uppercase text-ink-3">
          Intro taunt (when opponent opens)
        </label>
        <div className="flex items-center gap-1.5">
          <select
            value={introId}
            onChange={(e) => onChangeIntroId(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-line bg-[var(--color-surface)] px-2 py-1.5 text-xs font-semibold text-ink outline-none focus:border-accent"
            data-testid="taunt-intro-select"
          >
            <option value="">No intro taunt</option>
            {FRIEND_INTRO_TAUNTS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.text}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!introId}
            onClick={() => introId && void soundEngine.previewFriendTauntById(introId)}
            className="btn btn-secondary btn-sm shrink-0 px-2"
            title="Preview intro taunt"
            aria-label="Preview intro taunt"
            data-testid="taunt-intro-preview-btn"
          >
            <Volume2 className="h-3.5 w-3.5 text-accent" />
          </button>
        </div>
      </div>

      {/* Win Taunt */}
      <div className="space-y-1">
        <label className="block text-[10px] font-bold uppercase text-ink-3">
          Win taunt (if opponent loses)
        </label>
        <div className="flex items-center gap-1.5">
          <select
            value={winId}
            onChange={(e) => onChangeWinId(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-line bg-[var(--color-surface)] px-2 py-1.5 text-xs font-semibold text-ink outline-none focus:border-accent"
            data-testid="taunt-win-select"
          >
            <option value="">No win taunt</option>
            {FRIEND_WIN_TAUNTS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.text}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!winId}
            onClick={() => winId && void soundEngine.previewFriendTauntById(winId)}
            className="btn btn-secondary btn-sm shrink-0 px-2"
            title="Preview win taunt"
            aria-label="Preview win taunt"
            data-testid="taunt-win-preview-btn"
          >
            <Volume2 className="h-3.5 w-3.5 text-accent" />
          </button>
        </div>
      </div>

      {/* Optional Typed Note (Text only, max 80 chars) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-ink-3">
          <span>Optional text note (not voiced)</span>
          <span className="font-mono">
            {customNote.length}/{CUSTOM_TAUNT_NOTE_MAX_CHARS}
          </span>
        </div>
        <input
          type="text"
          maxLength={CUSTOM_TAUNT_NOTE_MAX_CHARS}
          value={customNote}
          onChange={(e) => onChangeCustomNote(e.target.value)}
          placeholder="Short roast or challenge note..."
          className="w-full rounded-lg border border-line bg-[var(--color-surface)] px-2.5 py-1.5 text-xs font-semibold text-ink placeholder:text-ink-3 outline-none focus:border-accent"
          data-testid="taunt-custom-note-input"
        />
        {effectiveError && (
          <p className="text-[11px] font-semibold text-danger" data-testid="taunt-note-error">
            {effectiveError}
          </p>
        )}
      </div>
    </div>
  );
}
