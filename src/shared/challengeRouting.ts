import type { CustomChallengeView, InitPayload } from './types';

export type InitialChallengeRoute =
  | {
      screen: 'custom-challenge';
      challengeId: string;
      view: CustomChallengeView | null;
      autoStartGhost: boolean;
      autoJoinLive: boolean;
      focusResults: boolean;
      missingChallenge: boolean;
    }
  | {
      screen: 'home';
      challengeId: null;
      view: null;
      autoStartGhost: false;
      autoJoinLive: false;
      focusResults: false;
      missingChallenge: false;
    };

export function readCustomChallengeIdFromPostData(postData: unknown): string | null {
  if (!postData || typeof postData !== 'object') return null;
  if ('customChallengeId' in postData && typeof postData.customChallengeId === 'string') {
    const trimmed = postData.customChallengeId.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Resolves the customChallengeId from launch context using:
 * 1. Explicit query parameter (`?challenge=...`)
 * 2. Launch postData.customChallengeId
 * 3. Stored host post mapping by post ID
 */
export async function resolveCustomChallengeIdForPost(params: {
  queryChallengeId?: string | null | undefined;
  postData?: unknown;
  postId?: string | null | undefined;
  readPostMapping: (postKeyId: string) => Promise<string | null | undefined>;
}): Promise<string | null> {
  const fromQuery = params.queryChallengeId?.trim() || null;
  if (fromQuery) return fromQuery;

  const fromPostData = readCustomChallengeIdFromPostData(params.postData);
  if (fromPostData) return fromPostData;

  const rawPostId = params.postId?.trim() || null;
  if (!rawPostId) return null;

  const barePostId = rawPostId.replace(/^t3_/, '');
  const candidates = Array.from(
    new Set([rawPostId, barePostId, barePostId ? `t3_${barePostId}` : ''].filter(Boolean))
  );

  for (const candidate of candidates) {
    const mapped = await params.readPostMapping(candidate);
    const cleaned = mapped?.trim();
    if (cleaned) return cleaned;
  }

  return null;
}

/**
 * Determines whether a first load should skip Home and open the custom challenge screen directly.
 * Any post with `customChallenge` or `postCustomChallengeId` (or an explicit launch/url challengeId)
 * ALWAYS routes to `'custom-challenge'` and NEVER falls back to `'home'`.
 */
export function resolveInitialScreenForInit(params: {
  init: Pick<InitPayload, 'customChallenge' | 'postCustomChallengeId'>;
  launchChallengeId?: string | null | undefined;
  urlChallengeId?: string | null | undefined;
  autoStartChallenge?: boolean | undefined;
  autoJoinChallenge?: boolean | undefined;
  focusResults?: boolean | undefined;
}): InitialChallengeRoute {
  const view = params.init.customChallenge ?? null;
  const challengeId =
    view?.challenge.id ??
    params.init.postCustomChallengeId ??
    params.launchChallengeId?.trim() ??
    params.urlChallengeId?.trim() ??
    null;

  if (!challengeId) {
    return {
      screen: 'home',
      challengeId: null,
      view: null,
      autoStartGhost: false,
      autoJoinLive: false,
      focusResults: false,
      missingChallenge: false,
    };
  }

  const missingChallenge = Boolean(params.init.postCustomChallengeId && !view);
  const canAutoPlay = Boolean(
    view &&
      !view.viewerIsHost &&
      !view.isClosed &&
      !view.isExpired &&
      !(view.isFull && view.viewerJoinStatus !== 'approved') &&
      view.challenge.status !== 'awaiting-host' &&
      (!view.challenge.approveJoiners || view.viewerJoinStatus === 'approved')
  );

  return {
    screen: 'custom-challenge',
    challengeId,
    view,
    autoStartGhost: Boolean(
      params.autoStartChallenge && canAutoPlay && view?.challenge.mode === 'ghost'
    ),
    autoJoinLive: Boolean(
      (params.autoJoinChallenge || params.autoStartChallenge) &&
        canAutoPlay &&
        view?.challenge.mode === 'live'
    ),
    focusResults: Boolean(
      params.focusResults ||
        (view &&
          (view.isClosed ||
            view.isExpired ||
            (!view.viewerIsHost && view.isFull && view.viewerJoinStatus !== 'approved')))
    ),
    missingChallenge,
  };
}
