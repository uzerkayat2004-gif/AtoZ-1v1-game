import rawFeatureExplainers from './featureExplainers.json';
import type { VoiceCategory } from './voices';

export type FeatureExplainerId =
  | 'ranked'
  | 'invite'
  | 'challenges'
  | 'dojo'
  | 'sprint'
  | 'cup'
  | 'rankings'
  | 'career';

export type FeatureExplainerDefinition = {
  featureId: FeatureExplainerId;
  name: string;
  explainerClipId: VoiceCategory;
  explainerScript: string;
  reusesRuleClip?: boolean | undefined;
};

export const FEATURE_EXPLAINERS: readonly FeatureExplainerDefinition[] =
  rawFeatureExplainers as unknown as readonly FeatureExplainerDefinition[];

export const FEATURE_EXPLAINER_IDS: readonly FeatureExplainerId[] = FEATURE_EXPLAINERS.map(
  (f) => f.featureId
);

const BY_ID = new Map<string, FeatureExplainerDefinition>(
  FEATURE_EXPLAINERS.map((f) => [f.featureId, f])
);

export function isValidFeatureExplainerId(value: string): value is FeatureExplainerId {
  return BY_ID.has(value);
}

export function getFeatureExplainerById(
  featureId: string
): FeatureExplainerDefinition | undefined {
  return BY_ID.get(featureId);
}

export function getFeatureExplainerStorageKey(
  featureId: FeatureExplainerId,
  userId?: string | null
): string {
  const scope = userId && userId.trim().length > 0 ? userId.trim() : 'guest';
  return `atoz:voice:featureExplainer:${scope}:${featureId}`;
}

export type MinimalStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export function readSeenFeatureExplainers(params: {
  serverSeen?: Partial<Record<string, boolean>> | undefined;
  localSeen?: Partial<Record<string, boolean>> | undefined;
  storage?: MinimalStorage | null | undefined;
  userId?: string | null | undefined;
}): Record<FeatureExplainerId, boolean> {
  const result = {} as Record<FeatureExplainerId, boolean>;
  for (const featureId of FEATURE_EXPLAINER_IDS) {
    let fromStorage = false;
    if (params.storage) {
      try {
        fromStorage =
          params.storage.getItem(getFeatureExplainerStorageKey(featureId, params.userId)) === '1';
      } catch {
        fromStorage = false;
      }
    }
    result[featureId] = Boolean(
      params.serverSeen?.[featureId] || params.localSeen?.[featureId] || fromStorage
    );
  }
  return result;
}

export function persistFeatureExplainerSeenLocal(
  featureId: FeatureExplainerId,
  storage: MinimalStorage | null | undefined,
  userId?: string | null | undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(getFeatureExplainerStorageKey(featureId, userId), '1');
  } catch {
    // ignore storage errors
  }
}

export type FeatureTapDecision =
  | {
      showCard: true;
      playAudio: boolean;
      markSeen: boolean;
      feature: FeatureExplainerDefinition;
    }
  | {
      showCard: false;
      playAudio: false;
      markSeen: false;
      feature: FeatureExplainerDefinition;
    };

/**
 * Pure decision helper for feature taps and "?" replay triggers:
 * - First tap EVER: shows explainer card, marks seen permanently, plays audio unless muted.
 * - Subsequent taps: skips card and goes straight to the feature.
 * - Replay ("?" button): always shows explainer card, plays audio unless muted, never re-runs feature action.
 */
export function resolveFeatureExplainerInteraction(params: {
  featureId: FeatureExplainerId;
  seenMap: Partial<Record<string, boolean>>;
  soundMuted: boolean;
  isReplay?: boolean | undefined;
}): FeatureTapDecision {
  const feature = getFeatureExplainerById(params.featureId);
  if (!feature) {
    throw new Error(`Unknown featureId: ${params.featureId}`);
  }
  if (params.isReplay) {
    return {
      showCard: true,
      playAudio: !params.soundMuted,
      markSeen: false,
      feature,
    };
  }
  if (params.seenMap[params.featureId]) {
    return {
      showCard: false,
      playAudio: false,
      markSeen: false,
      feature,
    };
  }
  return {
    showCard: true,
    playAudio: !params.soundMuted,
    markSeen: true,
    feature,
  };
}
