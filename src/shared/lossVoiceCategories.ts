import type { VoiceCategory } from './voices';

export const LOSS_VOICE_CATEGORIES: ReadonlySet<VoiceCategory> = new Set<VoiceCategory>([
  'roast_solo_fail',
  'roast_lost_bot',
  'roast_lost_player',
  'roast_close_loss',
  'roast_sudden_death',
  'roast_tug_lose',
  'roast_steal',
  'boss_lose',
  'gremlin_lose',
  'cup_ceremony_close',
  'match_lose',
  'round_1_lose',
  'round_2_lose',
  'round_3_lose',
  'round_4_lose',
  'round_5_lose',
  'friend_win',
]);

export function isLossVoiceCategory(category: VoiceCategory): boolean {
  return LOSS_VOICE_CATEGORIES.has(category);
}
