import { getDayNumber } from './calendar';
import { getRuleById } from './rules';
import type { DuelDailyKind, SoloDailyKind, TwistId } from './types';

export type VoiceCharacterId =
  | 'announcer'
  | 'cohost'
  | 'roaster'
  | 'trashtalker'
  | 'hypeman'
  | 'hypequeen'
  | 'coach';

export type DailyAnnouncerId = VoiceCharacterId;

export type ExplainerChallengeKind = 'solo' | '1v1' | 'twist' | 'troll' | 'cup' | 'custom';

export type VoiceCharacterSpec = {
  id: VoiceCharacterId;
  name: string;
  gender: 'male' | 'female';
  archetype: string;
  role: 'announcer' | 'cohost' | 'roaster' | 'trashtalker' | 'hypeman' | 'hypequeen' | 'coach';
  voiceId: string;
  voiceName: string;
  model: string;
  tagline: string;
};

export const VOICE_CHARACTERS: readonly VoiceCharacterSpec[] = [
  {
    id: 'announcer',
    name: 'Announcer',
    gender: 'male',
    archetype: 'Main Announcer',
    role: 'announcer',
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    voiceName: 'Adam - Dominant, Firm',
    model: 'eleven_multilingual_v2',
    tagline: 'Big arena energy for rules, countdowns, rounds, and Cup announcements.',
  },
  {
    id: 'cohost',
    name: 'Co-Host',
    gender: 'female',
    archetype: 'Studio Co-Host',
    role: 'cohost',
    voiceId: 'Xb7hH8MSUJpSbSDYk0k2',
    voiceName: 'Alice - Clear, Engaging Educator',
    model: 'eleven_multilingual_v2',
    tagline: 'Bright, confident studio host for mode intros, rules, Cup results, and PBs.',
  },
  {
    id: 'roaster',
    name: 'Roaster',
    gender: 'male',
    archetype: 'Sarcastic Roaster & Gremlin',
    role: 'roaster',
    voiceId: 'N2lVS1w4EtoT3dr4eOWO',
    voiceName: 'Callum - Husky Trickster',
    model: 'eleven_multilingual_v2',
    tagline: 'Deadpan bot-loss burns and mischievous Daily Troll Gremlin pranks.',
  },
  {
    id: 'trashtalker',
    name: 'Trash-Talker',
    gender: 'female',
    archetype: 'Savage Rival',
    role: 'trashtalker',
    voiceId: 'FGY2WhTYpPnrIDTdsKH5',
    voiceName: 'Laura - Enthusiast, Quirky Attitude',
    model: 'eleven_multilingual_v2',
    tagline: 'Playful, ruthless 1v1 roasts, timeout chirps, and rematch banter.',
  },
  {
    id: 'hypeman',
    name: 'Hype Man',
    gender: 'male',
    archetype: 'Arena Hype Man',
    role: 'hypeman',
    voiceId: 'IKne3meq5aSn9XLyUdCD',
    voiceName: 'Charlie - Deep, Confident, Energetic',
    model: 'eleven_multilingual_v2',
    tagline: 'Loud, high-voltage celebrations for wins, streaks, Top 5, and #1 crowns.',
  },
  {
    id: 'hypequeen',
    name: 'Hype Queen',
    gender: 'female',
    archetype: 'Hype Captain',
    role: 'hypequeen',
    voiceId: 'cgSgspJ2msm6clMCkdW9',
    voiceName: 'Jessica - Playful, Bright, Warm',
    model: 'eleven_multilingual_v2',
    tagline: 'Electric energy for wins, streaks, PBs, and rank promotions.',
  },
  {
    id: 'coach',
    name: 'Coach',
    gender: 'male',
    archetype: 'Veteran Coach',
    role: 'coach',
    voiceId: 'pqHfZKP75CvOlQylNhV4',
    voiceName: 'Bill - Wise, Mature, Balanced',
    model: 'eleven_multilingual_v2',
    tagline: 'Calm, steady encouragement for near misses and comeback runs.',
  },
] as const;

/**
 * Full 7-actor cast rotates as featured daily host while each role speaks its dedicated lines.
 */
export const DAILY_ANNOUNCER_IDS: readonly DailyAnnouncerId[] = [
  'announcer',
  'cohost',
  'roaster',
  'trashtalker',
  'hypeman',
  'hypequeen',
  'coach',
] as const;

export function getVoiceCharacterById(id: VoiceCharacterId): VoiceCharacterSpec {
  return VOICE_CHARACTERS.find((c) => c.id === id) ?? VOICE_CHARACTERS[0]!;
}

export function getDailyAnnouncerForDay(dayKey: string): VoiceCharacterSpec {
  const dayNum = getDayNumber(dayKey);
  const idx =
    ((dayNum % DAILY_ANNOUNCER_IDS.length) + DAILY_ANNOUNCER_IDS.length) %
    DAILY_ANNOUNCER_IDS.length;
  const id = DAILY_ANNOUNCER_IDS[idx] ?? 'announcer';
  return getVoiceCharacterById(id);
}

export type VoiceCategory =
  | 'taunt_start'
  | 'roast_solo_fail'
  | 'roast_lost_bot'
  | 'roast_lost_player'
  | 'roast_close_loss'
  | 'roast_sudden_death'
  | 'hype_win'
  | 'hype_pb'
  | 'hype_top5'
  | 'hype_rank1'
  | 'hype_streak'
  | 'rank_up'
  | 'rank_down'
  | 'boss_win'
  | 'boss_lose'
  | 'countdown_5'
  | 'countdown_4'
  | 'countdown_3'
  | 'countdown_2'
  | 'countdown_1'
  | 'countdown_go'
  | 'gremlin_intro'
  | 'gremlin_fake_go'
  | 'gremlin_rewind'
  | 'gremlin_detour'
  | 'gremlin_freeze'
  | 'gremlin_shuffle'
  | 'gremlin_upside_down'
  | 'gremlin_ghost_key'
  | 'gremlin_mirror'
  | 'gremlin_blackout_blink'
  | 'gremlin_key_swap'
  | 'gremlin_double_tap'
  | 'gremlin_invisible'
  | 'gremlin_decoy'
  | 'gremlin_fake_finish'
  | 'gremlin_shake'
  | 'gremlin_tiny_text'
  | 'gremlin_color_lie'
  | 'gremlin_slow_motion'
  | 'gremlin_win'
  | 'gremlin_lose'
  | 'cup_ceremony_winner'
  | 'cup_ceremony_close'
  | 'hype_tug_win'
  | 'roast_tug_lose'
  | 'hype_steal'
  | 'roast_steal'
  | 'friend_intro'
  | 'friend_win'
  | 'friend_respect'
  | 'welcome_first_visit'
  | 'explain_solo_beat_the_clock'
  | 'explain_solo_classic_sprint'
  | 'explain_solo_first_half_sprint'
  | 'explain_solo_second_half_sprint'
  | 'explain_solo_reverse'
  | 'explain_solo_every_other'
  | 'explain_solo_consonant_cruise'
  | 'explain_solo_double_vowels'
  | 'explain_solo_no_mistakes'
  | 'explain_solo_blind_after_5'
  | 'explain_solo_random_letters'
  | 'explain_solo_speed_ladder'
  | 'explain_solo_double_run'
  | 'explain_solo_half_reverse'
  | 'explain_solo_triple_run'
  | 'explain_solo_alphabet_sandwich'
  | 'explain_solo_skip_two'
  | 'explain_solo_capitals_only'
  | 'explain_solo_typo_tax'
  | 'explain_solo_memory_flash'
  | 'explain_solo_countdown_sprint'
  | 'explain_duel_random_letters'
  | 'explain_duel_mirror'
  | 'explain_duel_sudden_death'
  | 'explain_duel_handicap'
  | 'explain_duel_relay'
  | 'explain_duel_first_to_3'
  | 'explain_duel_tug_of_war'
  | 'explain_duel_steal'
  | 'explain_duel_pressure'
  | 'explain_duel_bo7_mixed'
  | 'explain_duel_half_blitz'
  | 'explain_duel_every_other'
  | 'explain_duel_double_vowels'
  | 'explain_duel_ranked'
  | 'explain_twist_first_half'
  | 'explain_twist_reverse'
  | 'explain_twist_skip'
  | 'explain_twist_skip_two'
  | 'explain_twist_sudden_death'
  | 'explain_twist_vowel_free'
  | 'explain_twist_blackout'
  | 'explain_twist_mirror'
  | 'explain_twist_double_vowels'
  | 'explain_twist_blind_5'
  | 'explain_twist_shuffled_sprint'
  | 'explain_twist_half_reverse'
  | 'explain_twist_alphabet_sandwich'
  | 'explain_troll_daily'
  | 'explain_cup_daily'
  | 'explain_custom_classic'
  | 'explain_custom_first_half'
  | 'explain_custom_reverse'
  | 'explain_custom_skip'
  | 'explain_custom_vowel_free'
  | 'explain_custom_double_vowels'
  | 'explain_custom_blackout'
  | 'explain_custom_mirror'
  | 'explain_custom_sudden_death'
  | 'explain_feature_ranked'
  | 'explain_feature_invite'
  | 'explain_feature_challenges'
  | 'explain_feature_dojo'
  | 'explain_feature_sprint'
  | 'explain_feature_rankings'
  | 'explain_feature_career'
  | 'round_1_win'
  | 'round_1_lose'
  | 'round_1_draw'
  | 'round_2_win'
  | 'round_2_lose'
  | 'round_2_draw'
  | 'round_3_win'
  | 'round_3_lose'
  | 'round_3_draw'
  | 'round_4_win'
  | 'round_4_lose'
  | 'round_4_draw'
  | 'round_5_win'
  | 'round_5_lose'
  | 'round_5_draw'
  | 'match_win'
  | 'match_lose'
  | 'mouse_only_keyboard_off';

/** All voice categories are recorded and voiced in public/audio/voice/manifest.json. */
export const TO_RECORD_VOICE_CATEGORIES: ReadonlySet<VoiceCategory> = new Set();

export function resolveRoundResultVoiceCategory(
  roundNumber: number,
  outcome: 'win' | 'lose' | 'draw'
): VoiceCategory | null {
  const rounded = Math.floor(roundNumber);
  if (rounded < 1 || rounded > 5) return null;
  return `round_${rounded}_${outcome}` as VoiceCategory;
}

/**
 * Single source of truth: resolves the explainer clip ID strictly by canonical ruleId.
 * Returns null if the ruleId is unknown — callers MUST NOT fall back to another rule's clip.
 */
export function resolveRuleExplainerClipId(ruleId: string): VoiceCategory | null {
  const rule = getRuleById(ruleId);
  return rule ? (rule.explainerClipId as VoiceCategory) : null;
}

export function resolveSoloExplainerCategory(kind: SoloDailyKind): VoiceCategory | null {
  return resolveRuleExplainerClipId(`solo:${kind}`);
}

export function resolveDuelExplainerCategory(kind: DuelDailyKind | 'ranked'): VoiceCategory | null {
  if (kind === 'ranked') return resolveRuleExplainerClipId('duel:ranked');
  return resolveRuleExplainerClipId(`duel:${kind}`);
}

export function resolveTwistExplainerCategory(twistId: TwistId): VoiceCategory | null {
  return resolveRuleExplainerClipId(`twist:${twistId}`);
}
