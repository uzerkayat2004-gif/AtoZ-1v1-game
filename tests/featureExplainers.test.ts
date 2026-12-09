import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FEATURE_EXPLAINERS,
  FEATURE_EXPLAINER_IDS,
  getFeatureExplainerById,
  persistFeatureExplainerSeenLocal,
  readSeenFeatureExplainers,
  resolveFeatureExplainerInteraction,
  type FeatureExplainerId,
  type MinimalStorage,
} from '../src/shared/featureExplainers';
import { DAILY_ANNOUNCER_IDS } from '../src/shared/voices';
import { SKIPPED_LEGACY_VOICE_IDS, VOICE_LINES_TO_RECORD } from '../src/shared/voiceCatalog';
import { SoundEngine } from '../src/client/engine/soundEngine';

function makeMemoryStorage(): MinimalStorage & { dump(): Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

describe('AtoZ v0.0.30 — First-tap feature explainers & cleaner Home', () => {

  it('shows explainer card on first tap only and skips it on subsequent taps', () => {
    const storage = makeMemoryStorage();
    const initialSeen = readSeenFeatureExplainers({ storage, userId: 'u_1' });
    expect(initialSeen.dojo).toBe(false);

    // First tap EVER: shows card, plays audio, marks seen
    const firstTap = resolveFeatureExplainerInteraction({
      featureId: 'dojo',
      seenMap: initialSeen,
      soundMuted: false,
    });
    expect(firstTap.showCard).toBe(true);
    expect(firstTap.playAudio).toBe(true);
    expect(firstTap.markSeen).toBe(true);
    expect(firstTap.feature.name).toBe('Bot Dojo');

    // Persist seen state
    persistFeatureExplainerSeenLocal('dojo', storage, 'u_1');
    const afterSeen = readSeenFeatureExplainers({ storage, userId: 'u_1' });
    expect(afterSeen.dojo).toBe(true);

    // Second tap: does NOT show card again, does NOT play audio
    const secondTap = resolveFeatureExplainerInteraction({
      featureId: 'dojo',
      seenMap: afterSeen,
      soundMuted: false,
    });
    expect(secondTap.showCard).toBe(false);
    expect(secondTap.playAudio).toBe(false);
    expect(secondTap.markSeen).toBe(false);
  });

  it('replays explainer any time via "?" button even after seen', () => {
    const seenMap: Record<FeatureExplainerId, boolean> = {
      ranked: true,
      invite: true,
      challenges: true,
      dojo: true,
      sprint: true,
      cup: true,
      rankings: true,
      career: true,
    };

    const replay = resolveFeatureExplainerInteraction({
      featureId: 'ranked',
      seenMap,
      soundMuted: false,
      isReplay: true,
    });
    expect(replay.showCard).toBe(true);
    expect(replay.playAudio).toBe(true);
    expect(replay.markSeen).toBe(false);
    expect(replay.feature.explainerClipId).toBe('explain_feature_ranked');
  });

  it('persists seen state in localStorage per user and falls back cleanly for guests', () => {
    const userStorage = makeMemoryStorage();
    persistFeatureExplainerSeenLocal('ranked', userStorage, 'p_alice');
    const aliceSeen = readSeenFeatureExplainers({
      serverSeen: undefined,
      storage: userStorage,
      userId: 'p_alice',
    });
    expect(aliceSeen.ranked).toBe(true);
    expect(aliceSeen.invite).toBe(false);

    const bobSeen = readSeenFeatureExplainers({
      serverSeen: undefined,
      storage: userStorage,
      userId: 'p_bob',
    });
    expect(bobSeen.ranked).toBe(false);

    // Guest fallback via localStorage
    const guestStorage = makeMemoryStorage();
    persistFeatureExplainerSeenLocal('career', guestStorage, null);
    const guestSeen = readSeenFeatureExplainers({
      serverSeen: undefined,
      storage: guestStorage,
      userId: null,
    });
    expect(guestSeen.career).toBe(true);
    expect(guestSeen.rankings).toBe(false);
  });

  it('shows card with text only (no voice playback) when sound is muted', async () => {
    const mutedDecision = resolveFeatureExplainerInteraction({
      featureId: 'sprint',
      seenMap: {},
      soundMuted: true,
    });
    expect(mutedDecision.showCard).toBe(true);
    expect(mutedDecision.playAudio).toBe(false);
    expect(mutedDecision.markSeen).toBe(true);
    expect(mutedDecision.feature.explainerScript).toContain('Solo Sprint');

    const mutedReplay = resolveFeatureExplainerInteraction({
      featureId: 'sprint',
      seenMap: { sprint: true },
      soundMuted: true,
      isReplay: true,
    });
    expect(mutedReplay.showCard).toBe(true);
    expect(mutedReplay.playAudio).toBe(false);

    // SoundEngine also refuses audio playback when masterMuted is true
    const engine = new SoundEngine();
    engine.configureMix({
      masterMuted: true,
      musicEnabled: false,
      voiceEnabled: true,
      captionsEnabled: true,
    });
    const outcome = await engine.playFeatureExplainer('sprint');
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBe('muted');
    expect(outcome.caption).toBe(getFeatureExplainerById('sprint')!.explainerScript);
  });

  it('reuses explain_cup_daily for Daily Cup and verifies all 8 features in manifest.json under 10s', () => {
    expect(FEATURE_EXPLAINERS).toHaveLength(8);
    expect(FEATURE_EXPLAINER_IDS).toEqual([
      'ranked',
      'invite',
      'challenges',
      'dojo',
      'sprint',
      'cup',
      'rankings',
      'career',
    ]);

    const cup = getFeatureExplainerById('cup');
    expect(cup).toBeDefined();
    expect(cup!.explainerClipId).toBe('explain_cup_daily');
    expect(cup!.reusesRuleClip).toBe(true);

    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      entries: Array<{
        characterId: string;
        category: string;
        caption: string;
        durationMs: number;
        available: boolean;
      }>;
    };

    for (const feature of FEATURE_EXPLAINERS) {
      const hit = manifest.entries.find(
        (e) => e.category === feature.explainerClipId && e.available
      );
      expect(hit, `Missing ${feature.explainerClipId}`).toBeDefined();
      expect(hit!.caption).toBe(feature.explainerScript);
      expect(hit!.durationMs).toBeLessThanOrEqual(10_000);
      expect(feature.explainerScript.toLowerCase()).not.toMatch(/reddit|subreddit/);
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps Home daily boards upfront to 1v1 and Solo with Twist, Troll and Cup collapsed in More', () => {
    const homeSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'client', 'views', 'HomeView.tsx'),
      'utf8'
    );
    expect(homeSource).toContain("const [moreOpen, setMoreOpen] = useState(false)");
    expect(homeSource).toContain('data-testid="home-more-toggle"');
    expect(homeSource).toContain('data-testid="home-more-content"');
    expect(homeSource).toContain('data-testid="today-podium-switch"');
    expect(homeSource).toContain('Twist, Troll &amp; Daily Cup');
  });

  it('voices explain_feature_ranked with ElevenLabs (zero skipped legacy clips or TO RECORD placeholders)', async () => {
    const ranked = getFeatureExplainerById('ranked')!;
    expect(ranked.explainerScript).toBe(
      'Quick Match 1v1. Race another challenger, best of three. Win to climb the ranks.'
    );
    expect(ranked.explainerScript.toLowerCase()).not.toMatch(/reddit/);
    expect(SKIPPED_LEGACY_VOICE_IDS.size).toBe(0);
    expect(VOICE_LINES_TO_RECORD).toHaveLength(0);

    const manifestPath = path.resolve(process.cwd(), 'public', 'audio', 'voice', 'manifest.json');
    const realManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      entries: Array<{ category: string; caption: string; available: boolean; file: string }>;
    };
    const rankedClip = realManifest.entries.find(
      (e) => e.category === 'explain_feature_ranked' && e.available
    );
    expect(rankedClip).toBeDefined();
    expect(rankedClip!.caption).toBe(ranked.explainerScript);
    expect(fs.existsSync(path.resolve(process.cwd(), 'public', rankedClip!.file))).toBe(true);
  });
});
