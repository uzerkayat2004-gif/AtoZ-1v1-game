import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  computeQwertyKeyStates,
  getQwertyRowsForDisplay,
  getRunSliceInfo,
} from '../../shared/qwertyLayout';
import {
  createKeyboardPointerController,
  type KeyboardPointerMeta,
} from '../utils/keyboardHitTest';

type MechanicalKeyboard3DProps = {
  sequence: string[];
  cursor: number;
  rivalCursor?: number | undefined;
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
  shiftActive?: boolean | undefined;
  onToggleShift?: (() => void) | undefined;
  spaceLabel?: string | undefined;
  modeBadge?: string | null | undefined;
  blockDesktopMouse?: boolean | undefined;
  onMouseBlocked?: (() => void) | undefined;
  onUntrustedEvent?: (() => void) | undefined;
  onPointerRelease?: ((pointerId: number, tsPerf: number) => void) | undefined;
  onLetterPress?: ((letter: string, meta?: KeyboardPointerMeta) => void) | undefined;
  onReset?: (() => void) | undefined;
  onSpaceClick?: (() => void) | undefined;
  topSlot?: ReactNode | undefined;
  bottomSlot?: ReactNode | undefined;
};

export function MechanicalKeyboard3D({
  sequence,
  cursor,
  rivalCursor,
  active,
  running,
  stunned,
  wrongLetter,
  recentHitLetter,
  hitKey = 0,
  shakeKey,
  mirrored = false,
  blackout = false,
  clickOnly = false,
  hideActiveHighlight = false,
  showKeyGuide = false,
  customRows,
  keyDisplayMap,
  shiftActive = false,
  onToggleShift,
  spaceLabel = 'A → Z  CUSTOM MECHANICAL',
  modeBadge,
  blockDesktopMouse = false,
  onMouseBlocked,
  onUntrustedEvent,
  onPointerRelease,
  onLetterPress,
  onReset,
  onSpaceClick,
  topSlot,
  bottomSlot,
}: MechanicalKeyboard3DProps) {
  const plateRef = useRef<HTMLDivElement | null>(null);
  const controller = useMemo(
    () => createKeyboardPointerController({ maxGapDistancePx: 24 }),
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

  const [row1 = [], row2 = [], row3 = []] = customRows ?? getQwertyRowsForDisplay(mirrored);
  const slice = getRunSliceInfo(sequence, cursor);
  const { sliceStart, visibleSlice } = slice;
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

  const justHitLetter = cursor > 0 ? sequence[cursor - 1] : undefined;
  const rivalTargetLetter =
    effectiveGuide && running && active && rivalCursor !== undefined && rivalCursor < sequence.length
      ? sequence[rivalCursor]
      : undefined;

  const renderAlphaCap = (letter: string) => {
    const rawVisualState = keyStates.get(letter) ?? 'idle';
    const isWrong = rawVisualState === 'wrong';
    const isJustHitState = rawVisualState === 'just-hit';
    const isTarget = effectiveGuide && rawVisualState === 'active';
    const isNext = effectiveGuide && rawVisualState === 'next';
    const isDone = effectiveGuide && rawVisualState === 'done';
    const isJustHit = (isJustHitState || letter === justHitLetter) && running;
    const isRivalTarget = effectiveGuide && letter === rivalTargetLetter && !isTarget;
    const isHoming = !blackout && (letter === 'F' || letter === 'J');
    const override = keyDisplayMap?.[letter];
    const shownLabel = override?.label ?? letter;
    const isMemeWord = shownLabel.length > 1;
    const visualState =
      !effectiveGuide && rawVisualState !== 'wrong' && rawVisualState !== 'just-hit'
        ? 'idle'
        : rawVisualState;

    let cls = 'mech-cap';
    if (isWrong) {
      cls = 'mech-cap-stun';
    } else if (isJustHitState) {
      cls = 'mech-cap-flash';
    } else if (isDone) {
      cls = 'mech-cap-done';
    } else if (isTarget) {
      cls = 'mech-cap-active';
    } else if (isNext) {
      cls = 'mech-cap-next';
    }
    if (isRivalTarget) {
      cls += ' mech-cap-rival';
    }

    return (
      <button
        key={letter}
        type="button"
        tabIndex={-1}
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
        data-key={letter}
        data-key-state={visualState}
        className={`group relative flex flex-1 touch-none select-none flex-col items-center justify-center font-mono font-extrabold ${
          clickOnly
            ? `h-[52px] [@media(min-height:800px)]:h-14 [@media(min-height:1000px)]:h-16 ${
                isMemeWord ? 'text-[11px] leading-none tracking-tight' : 'text-lg'
              }`
            : `h-12 [@media(min-height:900px)]:h-14 ${
                isMemeWord ? 'text-[10px] leading-none tracking-tight' : 'text-base'
              }`
        } ${
          onLetterPress && !(blockDesktopMouse && !clickOnly) ? 'cursor-pointer' : 'cursor-default'
        } ${cls}`}
      >
        <span
          key={isWrong ? `w${shakeKey}` : isJustHitState ? `h${hitKey}` : 's'}
          style={
            override?.tiltDeg
              ? { transform: `rotate(${override.tiltDeg}deg)` }
              : undefined
          }
          className={`pointer-events-none relative z-10 flex flex-col items-center justify-center transition-transform duration-75 group-active:translate-y-0.5 ${
            isJustHit && !isWrong ? 'translate-y-0.5' : ''
          } ${
            isWrong
              ? 'animate-key-shake'
              : isJustHitState
                ? 'animate-key-flash'
                : ''
          }`}
        >
          <span
            className={`transition-opacity duration-500 ${
              blackout ? 'opacity-0' : 'opacity-100'
            }`}
          >
            {shownLabel}
          </span>
          {override?.memeTag && !blackout ? (
            <span className="mt-0.5 text-[8px] font-bold leading-none opacity-75">
              {override.memeTag}
            </span>
          ) : (
            isHoming && (
              <span
                aria-hidden="true"
                className={`mt-0.5 h-[2px] w-3 rounded-full ${
                  isTarget || isJustHitState || isWrong
                    ? 'bg-white/80'
                    : isDone
                      ? 'bg-emerald-600/60 dark:bg-emerald-300/60'
                      : 'bg-slate-400/70 dark:bg-slate-400/50'
                }`}
              />
            )
          )}
        </span>
        {isTarget && !stunned && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 right-1 h-2 w-2 animate-ping motion-reduce:hidden rounded-full bg-amber-300"
          />
        )}
      </button>
    );
  };

  const capHeightCls = clickOnly
    ? 'h-[52px] [@media(min-height:800px)]:h-14 [@media(min-height:1000px)]:h-16'
    : 'h-12 [@media(min-height:900px)]:h-14';
  const bottomCapHeightCls = clickOnly
    ? 'h-12 [@media(min-height:800px)]:h-[52px] [@media(min-height:1000px)]:h-14'
    : 'h-11';

  return (
    <div
      className={`mx-auto w-full ${clickOnly ? 'max-w-5xl' : 'max-w-4xl xl:max-w-5xl'}`}
      style={{ perspective: '1400px' }}
    >
      <div
        className="mech-case-outer p-3 sm:p-5"
        style={{
          transform: 'rotateX(6deg)',
          transformOrigin: 'center bottom',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-1.5 left-1/2 h-1.5 w-14 -translate-x-1/2 rounded-t-md bg-slate-300 shadow-inner dark:bg-[#32302C]"
        />

        {topSlot && <div className="mb-3 px-1">{topSlot}</div>}

        {effectiveGuide && (
          <div
            className="mb-3 flex items-center justify-between gap-0.5 rounded-2xl border border-indigo-100/90 bg-white/85 px-2 py-1.5 shadow-inner dark:border-white/8 dark:bg-[#161513] sm:gap-1 sm:px-3"
            data-testid="practice-key-guide-ribbon"
          >
            {visibleSlice.map((ch, idx) => {
              const globalIdx = sliceStart + idx;
              const done = globalIdx < cursor;
              const cur = globalIdx === cursor && active;
              const isRivalHere =
                rivalCursor !== undefined &&
                rivalCursor > sliceStart &&
                rivalCursor <= sliceStart + 26 &&
                rivalCursor - 1 === globalIdx;
              return (
                <span
                  key={`seq-${globalIdx}`}
                  className={`relative flex h-6 flex-1 items-center justify-center rounded-md font-mono text-[11px] font-bold transition-all sm:text-xs ${
                    done
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : cur
                        ? stunned
                          ? 'scale-110 bg-[#FF4D6D] text-white shadow-xs'
                          : 'scale-110 bg-accent text-[var(--color-accent-ink)] shadow-xs'
                        : 'text-slate-400 dark:text-[#6E6A62]'
                  }`}
                >
                  {ch}
                  {isRivalHere && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-1 left-1/2 h-1.5 w-3 -translate-x-1/2 rounded-full bg-[#FF4D6D] shadow-[0_0_6px_rgba(255,77,109,0.8)]"
                    />
                  )}
                </span>
              );
            })}
          </div>
        )}

        <div
          ref={plateRef}
          className="mech-plate-well space-y-2 p-3 touch-none select-none"
          data-qwerty-grid="true"
          data-blackout={blackout ? 'true' : undefined}
          data-mirrored={mirrored ? 'true' : undefined}
          onPointerDown={
            onLetterPress
              ? (e) => {
                  controller.handleGridPointerDown(
                    plateRef.current,
                    e,
                    onLetterPress,
                    24,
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              tabIndex={-1}
              onClick={onReset}
              title="Leave"
              className={`mech-cap-novelty-coral flex w-14 shrink-0 cursor-pointer items-center justify-center font-mono text-[10px] font-extrabold tracking-tight transition hover:brightness-105 active:translate-y-0.5 ${capHeightCls}`}
            >
              ESC
            </button>
            {row1.map(renderAlphaCap)}
            <div className={`mech-cap-mod flex w-14 shrink-0 select-none items-center justify-center font-mono text-xs font-bold ${capHeightCls}`}>
              ⌫
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className={`mech-cap-mod flex w-16 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${capHeightCls}`}>
              TAB
            </div>
            <div className="flex flex-1 items-center gap-2">{row2.map(renderAlphaCap)}</div>
            <button
              type="button"
              tabIndex={-1}
              onClick={onSpaceClick}
              className={`mech-cap-novelty-amber flex w-18 shrink-0 cursor-pointer items-center justify-center font-mono text-[10px] font-extrabold transition hover:brightness-105 active:translate-y-0.5 ${capHeightCls}`}
            >
              ENTER ↵
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onToggleShift ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={onToggleShift}
                aria-pressed={shiftActive}
                data-testid="desktop-shift-toggle"
                className={`flex w-20 shrink-0 cursor-pointer items-center justify-center font-mono text-[10px] font-extrabold transition ${capHeightCls} ${
                  shiftActive
                    ? 'mech-cap-active text-accent ring-2 ring-accent'
                    : 'mech-cap-mod hover:brightness-105'
                }`}
              >
                {shiftActive ? 'SHIFT ON' : 'SHIFT'}
              </button>
            ) : (
              <div className={`mech-cap-mod flex w-20 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${capHeightCls}`}>
                SHIFT
              </div>
            )}
            <div className="flex flex-1 items-center gap-2 px-1">
              {row3.map(renderAlphaCap)}
            </div>
            {onToggleShift ? (
              <button
                type="button"
                tabIndex={-1}
                onClick={onToggleShift}
                aria-pressed={shiftActive}
                className={`flex w-22 shrink-0 cursor-pointer items-center justify-center font-mono text-[10px] font-extrabold transition ${capHeightCls} ${
                  shiftActive
                    ? 'mech-cap-active text-accent ring-2 ring-accent'
                    : 'mech-cap-mod hover:brightness-105'
                }`}
              >
                {shiftActive ? 'SHIFT ON' : 'SHIFT'}
              </button>
            ) : (
              <div className={`mech-cap-mod flex w-22 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${capHeightCls}`}>
                SHIFT
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className={`mech-cap-mod flex w-14 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${bottomCapHeightCls}`}>
              CTRL
            </div>
            <div className={`mech-cap-mod flex w-12 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${bottomCapHeightCls}`}>
              CMD
            </div>
            <div className={`mech-cap-mod flex w-12 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${bottomCapHeightCls}`}>
              ALT
            </div>

            <button
              type="button"
              tabIndex={-1}
              onClick={onSpaceClick}
              className={`mech-cap flex min-w-0 flex-1 cursor-pointer items-center justify-center overflow-hidden px-2 font-mono text-xs font-bold tracking-wider text-slate-500 transition hover:text-accent active:translate-y-0.5 dark:text-[#C8B6A2] ${bottomCapHeightCls}`}
            >
              <span className="relative z-10 flex min-w-0 items-center justify-center gap-2">
                <span className="inline-block h-1 w-6 shrink-0 rounded-full bg-indigo-200 dark:bg-[#EBA87B]/35" />
                <span className="truncate whitespace-nowrap">{spaceLabel}</span>
                <span className="inline-block h-1 w-6 shrink-0 rounded-full bg-indigo-200 dark:bg-[#EBA87B]/35" />
              </span>
            </button>

            <div className={`mech-cap-mod flex w-12 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold ${bottomCapHeightCls}`}>
              FN
            </div>
            {modeBadge ? (
              <div
                data-testid="keyboard-mode-badge"
                className={`mech-cap-mod flex min-w-14 shrink-0 select-none items-center justify-center gap-1 px-2 font-mono text-[10px] font-bold ${bottomCapHeightCls}`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {modeBadge}
              </div>
            ) : (
              <div
                data-testid="keyboard-mode-badge"
                className={`mech-cap-mod flex w-14 shrink-0 select-none items-center justify-center font-mono text-[10px] font-bold text-ink-3 ${bottomCapHeightCls}`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400/70" />
              </div>
            )}
          </div>
        </div>

        {bottomSlot && <div className="mt-3 px-1">{bottomSlot}</div>}
      </div>
    </div>
  );
}
