import { useEffect, useMemo, useRef } from 'react';
import {
  QWERTY_PHONE_LAYOUT,
  computeQwertyKeyStates,
  getQwertyRowsForDisplay,
  getRunSliceInfo,
} from '../../shared/qwertyLayout';
import type { RoundPhase } from '../../shared/typingEngine';
import {
  createKeyboardPointerController,
  type KeyboardPointerMeta,
} from '../utils/keyboardHitTest';
import { MechanicalKeyboard3D } from './MechanicalKeyboard3D';

type KeyRibbonProps = {
  sequence: string[];
  cursor: number;
  rivalCursor?: number | undefined;
  stunned: boolean;
  falseStarted: boolean;
  wrongLetter?: string | null | undefined;
  recentHitLetter?: string | null | undefined;
  hitKey?: number | undefined;
  shakeKey: number;
  phase: RoundPhase;
  stunRemainingRatio?: number | undefined;
  mirrored?: boolean | undefined;
  blackout?: boolean | undefined;
  clickOnly?: boolean | undefined;
  hideActiveHighlight?: boolean | undefined;
  showKeyGuide?: boolean | undefined;
  requireShift?: boolean | undefined;
  shiftActive?: boolean | undefined;
  onToggleShift?: (() => void) | undefined;
  customRows?: string[][] | undefined;
  keyDisplayMap?:
    | Record<
        string,
        {
          label?: string | undefined;
          memeTag?: string | undefined;
          tiltDeg?: number | undefined;
        }
      >
    | undefined;
  modeBadge?: string | null | undefined;
  spaceLabel?: string | undefined;
  hideRunProgress?: boolean | undefined;
  countdownSprint?: boolean | undefined;
  blockDesktopMouse?: boolean | undefined;
  onMouseBlocked?: (() => void) | undefined;
  onUntrustedEvent?: (() => void) | undefined;
  onPointerRelease?: ((pointerId: number, tsPerf: number) => void) | undefined;
  onLetterPress?: ((letter: string, meta?: KeyboardPointerMeta) => void) | undefined;
};

function PhoneQwertyKeyboard({
  sequence,
  cursor,
  active,
  running,
  stunned,
  wrongLetter,
  recentHitLetter,
  hitKey = 0,
  shakeKey,
  mirrored = false,
  blackout = false,
  hideActiveHighlight = false,
  showKeyGuide = false,
  customRows,
  clickOnly = false,
  blockDesktopMouse = false,
  onMouseBlocked,
  onUntrustedEvent,
  onPointerRelease,
  onLetterPress,
  keyDisplayMap,
}: {
  sequence: string[];
  cursor: number;
  active: boolean;
  running: boolean;
  stunned: boolean;
  wrongLetter?: string | null | undefined;
  recentHitLetter?: string | null | undefined;
  hitKey?: number | undefined;
  shakeKey: number;
  mirrored?: boolean | undefined;
  blackout?: boolean | undefined;
  clickOnly?: boolean | undefined;
  hideActiveHighlight?: boolean | undefined;
  showKeyGuide?: boolean | undefined;
  customRows?: string[][] | undefined;
  keyDisplayMap?:
    | Record<
        string,
        {
          label?: string | undefined;
          memeTag?: string | undefined;
          tiltDeg?: number | undefined;
        }
      >
    | undefined;
  modeBadge?: string | null | undefined;
  blockDesktopMouse?: boolean | undefined;
  onMouseBlocked?: (() => void) | undefined;
  onUntrustedEvent?: (() => void) | undefined;
  onPointerRelease?: ((pointerId: number, tsPerf: number) => void) | undefined;
  onLetterPress?: ((letter: string, meta?: KeyboardPointerMeta) => void) | undefined;
}) {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const controller = useMemo(
    () => createKeyboardPointerController({ maxGapDistancePx: 28 }),
    []
  );
  useEffect(() => () => controller.reset(), [controller]);
  const pointerGuard = useMemo(
    () => ({
      blockMouse: blockDesktopMouse && !clickOnly,
      onMouseBlocked,
      onUntrustedEvent,
    }),
    [blockDesktopMouse, clickOnly, onMouseBlocked, onUntrustedEvent]
  );

  const rows = customRows ?? getQwertyRowsForDisplay(mirrored);
  const effectiveGuide = Boolean(showKeyGuide && !blackout && !hideActiveHighlight);
  const keyStates = computeQwertyKeyStates({
    sequence,
    cursor,
    active,
    running,
    stunned,
    wrongLetter,
    recentHitLetter,
    showKeyGuide: effectiveGuide,
  });

  return (
    <div
      ref={dockRef}
      className="phone-kb-dock w-full space-y-1.5 p-1.5 touch-none select-none"
      data-testid="phone-qwerty-keyboard"
      data-qwerty-grid="true"
      data-blackout={blackout ? 'true' : undefined}
      data-mirrored={mirrored ? 'true' : undefined}
      onPointerDown={
        onLetterPress
          ? (e) => {
              controller.handleGridPointerDown(
                dockRef.current,
                e,
                onLetterPress,
                28,
                pointerGuard
              );
            }
          : undefined
      }
      onPointerUp={
        onPointerRelease
          ? (e) => {
              onPointerRelease(e.pointerId, performance.now());
            }
          : undefined
      }
      onPointerCancel={
        onPointerRelease
          ? (e) => {
              onPointerRelease(e.pointerId, performance.now());
            }
          : undefined
      }
    >
      {rows.map((row, rowIndex) => {
        const insetPct = QWERTY_PHONE_LAYOUT.rowSideInsetPct[rowIndex] ?? 0;
        return (
          <div
            key={`phone-row-${rowIndex}`}
            className="flex items-center"
            style={{
              gap: `${QWERTY_PHONE_LAYOUT.gapPx}px`,
              paddingLeft: `${insetPct}%`,
              paddingRight: `${insetPct}%`,
            }}
          >
            {row.map((letter) => {
              const rawVisualState = keyStates.get(letter) ?? 'idle';
              const isWrong = rawVisualState === 'wrong';
              const isJustHit = rawVisualState === 'just-hit';
              const isTarget = effectiveGuide && rawVisualState === 'active';
              const isDone = effectiveGuide && rawVisualState === 'done';
              const visualState =
                !effectiveGuide && !isWrong && !isJustHit ? 'idle' : rawVisualState;
              const override = keyDisplayMap?.[letter];
              const shownLabel = override?.label ?? letter;
              const isMemeWord = shownLabel.length > 1;

              let cls = 'phone-key';
              if (isWrong) cls = 'phone-key-wrong';
              else if (isJustHit) cls = 'phone-key-flash';
              else if (isTarget) cls = 'phone-key-active';
              else if (isDone) cls = 'phone-key-done';

              return (
                <button
                  key={letter}
                  type="button"
                  tabIndex={-1}
                  data-key={letter}
                  data-key-state={visualState}
                  onPointerDown={
                    onLetterPress
                      ? (e) => {
                          controller.handleKeyPointerDown(letter, e, onLetterPress, pointerGuard);
                        }
                      : undefined
                  }
                  onClick={
                    onLetterPress
                      ? (e) => {
                          controller.handleKeyClick(letter, e, onLetterPress, pointerGuard);
                        }
                      : undefined
                  }
                  style={{ height: `${QWERTY_PHONE_LAYOUT.keyHeightPx}px` }}
                  className={`group flex min-w-0 flex-1 touch-none select-none items-center justify-center font-mono font-extrabold transition-colors ${
                    isMemeWord ? 'text-[10px] leading-none tracking-tighter' : 'text-base'
                  } ${onLetterPress ? 'cursor-pointer' : 'cursor-default'} ${cls}`}
                >
                  <span
                    key={isWrong ? `w${shakeKey}` : isJustHit ? `h${hitKey}` : 's'}
                    style={
                      override?.tiltDeg
                        ? { transform: `rotate(${override.tiltDeg}deg)` }
                        : undefined
                    }
                    className={`pointer-events-none transition-transform duration-75 group-active:translate-y-0.5 group-active:scale-95 ${
                      isWrong
                        ? 'animate-key-shake'
                        : isJustHit
                          ? 'animate-key-flash'
                          : ''
                    } ${blackout ? 'opacity-0' : 'opacity-100'}`}
                  >
                    {shownLabel}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function KeyRibbon({
  sequence,
  cursor,
  rivalCursor,
  stunned,
  falseStarted,
  wrongLetter,
  recentHitLetter,
  hitKey = 0,
  shakeKey,
  phase,
  stunRemainingRatio = 1,
  mirrored = false,
  blackout = false,
  clickOnly = false,
  hideActiveHighlight = false,
  showKeyGuide = false,
  requireShift = false,
  shiftActive = false,
  onToggleShift,
  customRows,
  modeBadge,
  spaceLabel: customSpaceLabel,
  hideRunProgress = false,
  countdownSprint = false,
  blockDesktopMouse = false,
  onMouseBlocked,
  onUntrustedEvent,
  onPointerRelease,
  onLetterPress,
  keyDisplayMap,
}: KeyRibbonProps) {
  const slice = getRunSliceInfo(sequence, cursor);
  const blitzCycle = Math.floor(cursor / 26) + 1;
  const finalStretch = !countdownSprint && phase === 'racing' && slice.total - cursor <= 6;
  const active = phase !== 'finished';
  const running = phase === 'racing';

  const effectiveGuide = Boolean(showKeyGuide && !blackout && !hideActiveHighlight);
  const spaceLabel = customSpaceLabel
    ? customSpaceLabel
    : phase === 'ready' || phase === 'countdown'
      ? 'A → Z · QWERTY'
      : stunned
        ? 'WRONG KEY · 0.25s'
        : hideActiveHighlight
          ? countdownSprint
            ? `FROM MEMORY · ${cursor} LETTERS`
            : `FROM MEMORY · ${cursor}/${slice.total}`
          : countdownSprint
            ? effectiveGuide
              ? `RUN ${blitzCycle} · [${sequence[cursor] ?? 'A'}] · ${cursor} LETTERS`
              : `RUN ${blitzCycle} · ${cursor} LETTERS`
            : effectiveGuide
              ? `RUN ${slice.currentRun}/${slice.totalRuns} · [${sequence[cursor] ?? 'Z'}] · ${cursor}/${slice.total}`
              : `RUN ${slice.currentRun}/${slice.totalRuns} · ${cursor}/${slice.total}`;

  return (
    <div
      className={`space-y-2 transition-opacity ${
        phase === 'ready' ? 'pointer-events-none opacity-55' : 'opacity-100'
      }`}
    >
      {/* Run counter + letter progress bar always shown directly above the keyboard */}
      {!hideRunProgress && (
        <div
          className="mx-auto flex w-full max-w-4xl items-center justify-between px-1 font-mono text-xs font-bold text-ink-2"
          data-testid="keyboard-run-progress"
        >
          <span className="rounded-full bg-indigo-500/12 px-2.5 py-0.5 text-accent dark:bg-[#EBA87B]/18 dark:text-[#F5DFC9]">
            {countdownSprint ? `Run ${blitzCycle}` : `Run ${slice.currentRun}/${slice.totalRuns}`}
          </span>
          {finalStretch && (
            <span className="hidden text-[11px] font-extrabold text-accent sm:inline">
              FINAL STRETCH
            </span>
          )}
          <span>
            {countdownSprint
              ? `${cursor} ${cursor === 1 ? 'letter' : 'letters'}`
              : `${cursor} / ${slice.total}`}
          </span>
        </div>
      )}

      {requireShift && onToggleShift && (
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-2 px-1">
          <span className="text-[11px] font-bold text-ink-2">
            Capitals Only: hold Shift or lock CAPS below
          </span>
          <button
            type="button"
            tabIndex={-1}
            onClick={onToggleShift}
            aria-pressed={shiftActive}
            data-testid="shift-lock-toggle"
            className={`rounded-full px-3 py-1 font-mono text-[11px] font-extrabold transition ${
              shiftActive
                ? 'bg-accent text-white shadow-sm'
                : 'border border-amber-400/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
            }`}
          >
            {shiftActive ? '⇧ CAPS LOCK: ON' : '⇧ TAP TO LOCK CAPS'}
          </button>
        </div>
      )}

      {/* Phone (<640px): full-width native-proportioned QWERTY keyboard */}
      <div className="sm:hidden">
        <PhoneQwertyKeyboard
          sequence={sequence}
          cursor={cursor}
          active={active}
          running={running}
          stunned={stunned}
          wrongLetter={wrongLetter}
          recentHitLetter={recentHitLetter}
          hitKey={hitKey}
          shakeKey={shakeKey}
          mirrored={mirrored}
          blackout={blackout}
          clickOnly={clickOnly}
          hideActiveHighlight={hideActiveHighlight}
          showKeyGuide={effectiveGuide}
          customRows={customRows}
          keyDisplayMap={keyDisplayMap}
          blockDesktopMouse={blockDesktopMouse}
          onMouseBlocked={onMouseBlocked}
          onUntrustedEvent={onUntrustedEvent}
          onPointerRelease={onPointerRelease}
          onLetterPress={onLetterPress}
        />
      </div>

      {/* Desktop (>=640px): full-size tactile 3D QWERTY keyboard */}
      <div className="hidden sm:block" data-testid="desktop-qwerty-keyboard">
        <MechanicalKeyboard3D
          sequence={sequence}
          cursor={cursor}
          rivalCursor={rivalCursor}
          active={active}
          running={running}
          stunned={stunned}
          wrongLetter={wrongLetter}
          recentHitLetter={recentHitLetter}
          hitKey={hitKey}
          shakeKey={shakeKey}
          mirrored={mirrored}
          blackout={blackout}
          clickOnly={clickOnly}
          hideActiveHighlight={hideActiveHighlight}
          showKeyGuide={effectiveGuide}
          customRows={customRows}
          keyDisplayMap={keyDisplayMap}
          shiftActive={shiftActive}
          onToggleShift={requireShift ? onToggleShift : undefined}
          spaceLabel={spaceLabel}
          modeBadge={modeBadge}
          blockDesktopMouse={blockDesktopMouse}
          onMouseBlocked={onMouseBlocked}
          onUntrustedEvent={onUntrustedEvent}
          onPointerRelease={onPointerRelease}
          onLetterPress={onLetterPress}
        />
      </div>

      {/* Stun progress indicator (only rendered when stunned; no duplicate START prompt) */}
      {stunned && (
        <div className="mx-auto max-w-xs space-y-1 text-center">
          <div className="text-xs font-bold text-danger">
            {falseStarted ? 'Too early — frozen 0.30s' : 'Wrong key — frozen 0.25s'}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-rose-100 dark:bg-rose-950/60">
            <div
              className="h-full rounded-full bg-danger"
              style={{ width: `${Math.max(0, Math.min(100, stunRemainingRatio * 100))}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
