import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  Lock,
  Palette,
  RotateCcw,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import {
  KEYBOARD_CAP_SHAPES,
  KEYBOARD_FINISHES,
  KEYBOARD_LIGHTINGS,
  KEYBOARD_SKINS,
  getKeyboardSkinStatuses,
  resolveActiveKeyboardSkin,
  resolveKeyboardHardwareVariants,
  type KeyboardCapShape,
  type KeyboardFinish,
  type KeyboardLighting,
  type KeyboardSkinCategory,
  type KeyboardSkinId,
} from '../../shared/keyboardSkins';
import { ALPHABET } from '../../shared/sequences';
import type { AudioProfile, GameSettings, PlayerProfile } from '../../shared/types';
import { soundEngine } from '../engine/soundEngine';
import { KeyRibbon } from './KeyRibbon';

type SkinsViewProps = {
  profile: PlayerProfile | null;
  settings: GameSettings;
  audioProfile: AudioProfile;
  onUpdateSetting: <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => void;
};

type FilterTab = 'all' | 'unlocked' | KeyboardSkinCategory;

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'all', label: 'All Skins' },
  { id: 'unlocked', label: 'Unlocked' },
  { id: 'starter', label: 'Starter' },
  { id: 'streak', label: 'Streak' },
  { id: 'competitive', label: 'Competitive' },
  { id: 'mastery', label: 'Mastery' },
];

const CATEGORY_BADGES: Record<KeyboardSkinCategory, { label: string; cls: string }> = {
  starter: {
    label: 'Starter',
    cls: 'border-slate-300/60 bg-slate-100/80 text-slate-700 dark:border-white/15 dark:bg-white/10 dark:text-slate-200',
  },
  streak: {
    label: 'Streak',
    cls: 'border-amber-400/40 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  },
  competitive: {
    label: 'Arena',
    cls: 'border-rose-400/40 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  },
  mastery: {
    label: 'Mastery',
    cls: 'border-indigo-400/45 bg-indigo-500/14 text-indigo-700 dark:border-indigo-300/35 dark:text-indigo-200',
  },
};

function applyKeyboardAppearanceDataset(params: {
  skinId: KeyboardSkinId;
  capShape: KeyboardCapShape;
  finish: KeyboardFinish;
  lighting: KeyboardLighting;
}): void {
  if (typeof document === 'undefined') return;
  const { dataset } = document.documentElement;
  if (params.skinId === 'classic') {
    delete dataset.kbSkin;
  } else {
    dataset.kbSkin = params.skinId;
  }
  if (params.capShape === 'cherry') {
    delete dataset.kbShape;
  } else {
    dataset.kbShape = params.capShape;
  }
  if (params.finish === 'satin') {
    delete dataset.kbFinish;
  } else {
    dataset.kbFinish = params.finish;
  }
  if (params.lighting === 'clean') {
    delete dataset.kbLighting;
  } else {
    dataset.kbLighting = params.lighting;
  }
}

export function SkinsView({
  profile,
  settings,
  audioProfile,
  onUpdateSetting,
}: SkinsViewProps) {
  const skinStatuses = useMemo(() => getKeyboardSkinStatuses(profile), [profile]);
  const equippedSkinId = resolveActiveKeyboardSkin(settings.keyboardSkin, profile);
  const hardwareVariants = useMemo(() => resolveKeyboardHardwareVariants(settings), [settings]);

  const [previewSkinId, setPreviewSkinId] = useState<KeyboardSkinId | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [demoCursor, setDemoCursor] = useState(5); // Highlight 'F' initially
  const [hitKey, setHitKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [wrongLetter, setWrongLetter] = useState<string | null>(null);
  const [recentHitLetter, setRecentHitLetter] = useState<string | null>(null);

  const displayedSkinId = previewSkinId ?? equippedSkinId;
  const displayedSkin =
    skinStatuses.find((s) => s.id === displayedSkinId) ?? skinStatuses[0]!;
  const unlockedCount = skinStatuses.filter((s) => s.unlocked).length;

  // Apply temporary showcase preview while inspecting any skin (including locked mastery skins),
  // cleanly restoring the player's equipped skin on unmount or clear.
  useEffect(() => {
    applyKeyboardAppearanceDataset({
      skinId: displayedSkinId,
      capShape: hardwareVariants.capShape,
      finish: hardwareVariants.finish,
      lighting: hardwareVariants.lighting,
    });
    return () => {
      applyKeyboardAppearanceDataset({
        skinId: equippedSkinId,
        capShape: hardwareVariants.capShape,
        finish: hardwareVariants.finish,
        lighting: hardwareVariants.lighting,
      });
    };
  }, [displayedSkinId, equippedSkinId, hardwareVariants]);

  const handleTestKeyPress = useCallback(
    (letter: string) => {
      const upper = letter.toUpperCase();
      if (!/^[A-Z]$/.test(upper)) return;
      soundEngine.unlockFromGesture();
      const target = ALPHABET[demoCursor] ?? 'A';
      if (upper === target) {
        soundEngine.playKeyHit(demoCursor, audioProfile);
        setWrongLetter(null);
        setRecentHitLetter(upper);
        setHitKey((k) => k + 1);
        setDemoCursor((prev) => (prev + 1 >= ALPHABET.length ? 0 : prev + 1));
      } else {
        soundEngine.playFalseStart(audioProfile);
        setWrongLetter(upper);
        setShakeKey((k) => k + 1);
      }
    },
    [audioProfile, demoCursor]
  );

  // Let desktop users type A-Z directly on the Skins Studio page to test sound + key lighting
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (/^[a-zA-Z]$/.test(e.key)) {
        handleTestKeyPress(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTestKeyPress]);

  const filteredSkins = useMemo(() => {
    if (filterTab === 'all') return skinStatuses;
    if (filterTab === 'unlocked') return skinStatuses.filter((s) => s.unlocked);
    return skinStatuses.filter((s) => s.category === filterTab);
  }, [filterTab, skinStatuses]);

  const handleEquipOrPreview = (skin: (typeof skinStatuses)[number]) => {
    soundEngine.unlockFromGesture();
    if (skin.unlocked) {
      setPreviewSkinId(null);
      onUpdateSetting('keyboardSkin', skin.id);
    } else {
      setPreviewSkinId(skin.id);
    }
  };

  const handleRandomize = () => {
    soundEngine.unlockFromGesture();
    const unlocked = skinStatuses.filter((s) => s.unlocked);
    if (unlocked.length > 0) {
      const other = unlocked.filter((s) => s.id !== equippedSkinId);
      const pickPool = other.length > 0 ? other : unlocked;
      const nextSkin = pickPool[Math.floor(Math.random() * pickPool.length)]!;
      setPreviewSkinId(null);
      onUpdateSetting('keyboardSkin', nextSkin.id);
    }
    const nextShape =
      KEYBOARD_CAP_SHAPES[Math.floor(Math.random() * KEYBOARD_CAP_SHAPES.length)]!.id;
    const nextFinish =
      KEYBOARD_FINISHES[Math.floor(Math.random() * KEYBOARD_FINISHES.length)]!.id;
    const nextLighting =
      KEYBOARD_LIGHTINGS[Math.floor(Math.random() * KEYBOARD_LIGHTINGS.length)]!.id;
    onUpdateSetting('keyboardCapShape', nextShape);
    onUpdateSetting('keyboardFinish', nextFinish);
    onUpdateSetting('keyboardLighting', nextLighting);
  };

  const currentShapeLabel =
    KEYBOARD_CAP_SHAPES.find((s) => s.id === hardwareVariants.capShape)?.name ?? 'Sculpted';
  const currentFinishLabel =
    KEYBOARD_FINISHES.find((f) => f.id === hardwareVariants.finish)?.name ?? 'Satin PBT';
  const currentLightingLabel =
    KEYBOARD_LIGHTINGS.find((l) => l.id === hardwareVariants.lighting)?.name ?? 'Chassis Halo';

  return (
    <div
      className="mx-auto flex w-full max-w-4xl flex-col gap-4"
      data-testid="skins-studio-view"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="eyebrow flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5" />
            <span>Keyboard Studio</span>
          </div>
          <h1 className="text-xl font-black tracking-tight text-ink sm:text-2xl">
            Skins &amp; Hardware Variants
          </h1>
          <p className="text-xs font-medium text-ink-2">
            Customize your chassis colorway, keycap profile, surface finish, and RGB aura.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="subtile inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-extrabold text-ink"
            data-testid="skins-unlocked-counter"
          >
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            {unlockedCount}/{KEYBOARD_SKINS.length} unlocked
          </span>
          <button
            type="button"
            onClick={handleRandomize}
            data-testid="skins-randomize-btn"
            className="btn btn-secondary btn-sm gap-1.5"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Randomize
          </button>
        </div>
      </div>

      {/* Live Interactive 3D Keyboard Stage */}
      <section
        className="card space-y-3 rounded-3xl p-4 sm:p-5"
        data-testid="skins-live-stage"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm font-black text-ink sm:text-base">
              {displayedSkin.name}
            </span>
            <span className="subtile rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-ink-2">
              {currentShapeLabel} · {currentFinishLabel} · {currentLightingLabel}
            </span>
            {previewSkinId && previewSkinId !== equippedSkinId && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/12 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-amber-800 dark:text-amber-200"
                data-testid="skins-preview-pill"
              >
                <Eye className="h-3 w-3" />
                Preview ({displayedSkin.progressLabel})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {previewSkinId && previewSkinId !== equippedSkinId && (
              <button
                type="button"
                onClick={() => setPreviewSkinId(null)}
                className="btn btn-ghost btn-sm text-xs text-ink-2"
                data-testid="skins-reset-preview-btn"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Back to Equipped
              </button>
            )}
            <span className="hidden font-mono text-[11px] font-semibold text-ink-3 sm:inline">
              Tap or press {ALPHABET[demoCursor]} to test feel
            </span>
          </div>
        </div>

        <div className="overflow-x-hidden py-1">
          <KeyRibbon
            sequence={[...ALPHABET]}
            cursor={demoCursor}
            phase="racing"
            stunned={false}
            falseStarted={false}
            wrongLetter={wrongLetter}
            recentHitLetter={recentHitLetter}
            hitKey={hitKey}
            shakeKey={shakeKey}
            showKeyGuide={true}
            hideRunProgress={true}
            spaceLabel={`${displayedSkin.name.toUpperCase()}  ·  ${displayedSkin.deckBadge}`}
            modeBadge={currentLightingLabel.toUpperCase()}
            onLetterPress={handleTestKeyPress}
          />
        </div>
      </section>

      {/* Hardware Variants Panel: Shape × Material Finish × Lighting */}
      <section
        className="card grid grid-cols-1 gap-3.5 rounded-3xl p-4 sm:grid-cols-3 sm:p-5"
        data-testid="skins-variants-panel"
      >
        {/* 1. Keycap Shape */}
        <div className="space-y-2">
          <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
            Keycap Profile
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {KEYBOARD_CAP_SHAPES.map((opt) => {
              const selected = hardwareVariants.capShape === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playKeyHit(2, audioProfile);
                    onUpdateSetting('keyboardCapShape', opt.id);
                  }}
                  data-testid={`skin-shape-${opt.id}`}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    selected
                      ? 'border-accent bg-accent/12 text-ink ring-1 ring-accent/35'
                      : 'border-line bg-white/60 text-ink-2 hover:border-accent/50 dark:bg-white/4'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-ink">{opt.name}</div>
                    <div className="truncate text-[10px] font-medium text-ink-3">
                      {opt.tagline}
                    </div>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Surface Finish */}
        <div className="space-y-2">
          <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
            Surface Material
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {KEYBOARD_FINISHES.map((opt) => {
              const selected = hardwareVariants.finish === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playKeyHit(4, audioProfile);
                    onUpdateSetting('keyboardFinish', opt.id);
                  }}
                  data-testid={`skin-finish-${opt.id}`}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    selected
                      ? 'border-accent bg-accent/12 text-ink ring-1 ring-accent/35'
                      : 'border-line bg-white/60 text-ink-2 hover:border-accent/50 dark:bg-white/4'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-ink">{opt.name}</div>
                    <div className="truncate text-[10px] font-medium text-ink-3">
                      {opt.tagline}
                    </div>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Lighting Effect */}
        <div className="space-y-2">
          <div className="font-mono text-[11px] font-extrabold uppercase tracking-wider text-ink-2">
            Ambient Lighting
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {KEYBOARD_LIGHTINGS.map((opt) => {
              const selected = hardwareVariants.lighting === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    soundEngine.playKeyHit(6, audioProfile);
                    onUpdateSetting('keyboardLighting', opt.id);
                  }}
                  data-testid={`skin-lighting-${opt.id}`}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                    selected
                      ? 'border-accent bg-accent/12 text-ink ring-1 ring-accent/35'
                      : 'border-line bg-white/60 text-ink-2 hover:border-accent/50 dark:bg-white/4'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-ink">{opt.name}</div>
                    <div className="truncate text-[10px] font-medium text-ink-3">
                      {opt.tagline}
                    </div>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Filter Bar + 12 Studio Skins Grid */}
      <section className="space-y-3" data-testid="skins-gallery-section">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_TABS.map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id)}
                data-testid={`skin-filter-${tab.id}`}
                className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[11px] font-extrabold transition ${
                  active
                    ? 'border-accent bg-accent text-[var(--color-accent-ink)] shadow-xs'
                    : 'border-line bg-white/70 text-ink-2 hover:border-accent/50 dark:bg-white/5'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredSkins.map((skin) => {
            const equipped = equippedSkinId === skin.id;
            const previewing = displayedSkinId === skin.id;
            const catMeta = CATEGORY_BADGES[skin.category];
            const [caseHex, keyHex, activeHex] = skin.swatches;

            return (
              <div
                key={skin.id}
                data-testid={`kb-skin-${skin.id}`}
                className={`card relative flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition ${
                  equipped
                    ? 'border-accent ring-2 ring-accent/35'
                    : previewing
                      ? 'border-amber-400 ring-1 ring-amber-400/50'
                      : 'border-line hover:border-accent/55'
                }`}
              >
                {/* Miniature 3D Hardware Mockup Bar */}
                <div
                  className="flex items-center justify-between gap-2 rounded-xl border border-black/10 p-2.5 shadow-inner dark:border-white/10"
                  style={{ backgroundColor: caseHex }}
                >
                  <div className="flex items-center gap-1.5">
                    {(['A', 'B', 'C'] as const).map((k, idx) => (
                      <span
                        key={k}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-black/15 font-mono text-[11px] font-black shadow-[0_2.5px_0_rgba(0,0,0,0.28)]"
                        style={{
                          backgroundColor: idx === 1 ? activeHex : keyHex,
                          color:
                            idx === 1
                              ? skin.id === 'midnight' ||
                                skin.id === 'cyber-gold' ||
                                skin.id === 'gremlin' ||
                                skin.id === 'emerald-circuit' ||
                                skin.id === 'obsidian-forge'
                                ? '#111827'
                                : '#FFFFFF'
                              : skin.id === 'classic' ||
                                  skin.id === 'sakura' ||
                                  skin.id === 'nordic-frost' ||
                                  skin.id === 'matcha-latte'
                                ? '#0F172A'
                                : '#F8FAFC',
                        }}
                      >
                        {k}
                      </span>
                    ))}
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider ${catMeta.cls}`}
                  >
                    {catMeta.label}
                  </span>
                </div>

                {/* Title + Description */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-black text-ink">{skin.name}</div>
                    {equipped ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-accent">
                        <Check className="h-3 w-3" />
                        Equipped
                      </span>
                    ) : !skin.unlocked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-ink-3" />
                    ) : null}
                  </div>
                  <div className="font-mono text-[10px] font-bold text-accent/90">
                    {skin.edition}
                  </div>
                  <p className="text-[11px] font-medium leading-snug text-ink-2">
                    {skin.unlocked ? skin.tagline : skin.unlockHint}
                  </p>
                </div>

                {/* Action Footer */}
                <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2">
                  <span className="font-mono text-[10px] font-bold text-ink-3">
                    {skin.unlocked ? 'Ready to equip' : skin.progressLabel}
                  </span>
                  {skin.unlocked ? (
                    <button
                      type="button"
                      onClick={() => handleEquipOrPreview(skin)}
                      data-testid={`kb-skin-action-${skin.id}`}
                      className={`btn btn-sm text-xs ${
                        equipped ? 'btn-secondary' : 'btn-primary'
                      }`}
                    >
                      {equipped ? 'Active' : 'Equip Skin'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleEquipOrPreview(skin)}
                      data-testid={`kb-skin-action-${skin.id}`}
                      className="btn btn-ghost btn-sm gap-1 border border-line text-xs text-ink"
                    >
                      <Eye className="h-3 w-3" />
                      {previewing ? 'Previewing' : 'Preview'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
