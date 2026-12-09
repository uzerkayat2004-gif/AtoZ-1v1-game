import skippedIds from './voiceSkipList.json';

/**
 * Legacy audio sprite clip IDs skipped at runtime because the pre-rendered
 * Deepgram tracks reference outdated copy (e.g. explain_feature_ranked).
 * Replaced by captions-only until re-recorded.
 */
export const SKIPPED_LEGACY_VOICE_IDS: ReadonlySet<string> = new Set(skippedIds);

export function isSkippedLegacyVoiceId(id: string | null | undefined): boolean {
  return Boolean(id && SKIPPED_LEGACY_VOICE_IDS.has(id));
}
