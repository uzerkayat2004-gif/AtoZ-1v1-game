#!/usr/bin/env node
/**
 * ElevenLabs Audio Generator for AtoZ 1v1 Desktop
 *
 * Replaces all voice lines, SFX, result stings, and featured music loops using
 * the ElevenLabs API (build-time only; the shipped game never calls ElevenLabs).
 *
 * Usage:
 *   node scripts/generate-elevenlabs-audio.mjs --dry-run
 *   node scripts/generate-elevenlabs-audio.mjs
 *   node scripts/generate-elevenlabs-audio.mjs --only=sfx
 *   node scripts/generate-elevenlabs-audio.mjs --only=music
 *   node scripts/generate-elevenlabs-audio.mjs --only=voice
 *   node scripts/generate-elevenlabs-audio.mjs --force=announcer:countdown_go:1
 *   node scripts/generate-elevenlabs-audio.mjs --force
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHARACTER_BANKS,
  ROUND_AND_MATCH_RESULT_SCRIPTS,
} from './voice-scripts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// =============================================================================
// 1. VOICE CAST CONFIGURATION (7 distinct ElevenLabs voices — 4 Male, 3 Female)
//    Every character keeps a fixed voiceId + voice_settings across every line.
// =============================================================================
export const VOICE_CAST = {
  announcer: {
    id: 'announcer',
    name: 'Announcer',
    roleTitle: 'Main Announcer',
    gender: 'male',
    age: 'middle_aged',
    accent: 'American',
    archetype: 'Game-Show Broadcast Announcer',
    tagline: 'Big arena energy for rules, countdowns, rounds, and Cup announcements.',
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    voiceName: 'Adam - Dominant, Firm',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.45,
      similarity_boost: 0.80,
      style: 0.35,
      use_speaker_boost: true,
    },
    categories: [
      'explain_solo_* (male split)',
      'explain_duel_* (male split)',
      'explain_twist_* (male split)',
      'explain_custom_* (male split)',
      'explain_cup_daily',
      'explain_feature_ranked',
      'explain_feature_sprint',
      'countdown_5..1',
      'countdown_go',
      'round_1..5_{win,lose,draw}',
      'match_win',
      'match_lose',
      'mouse_only_keyboard_off',
      'welcome_first_visit (male)',
      'cup_ceremony_winner (male)',
      'boss_win / boss_lose (male)',
    ],
  },
  cohost: {
    id: 'cohost',
    name: 'Co-Host',
    roleTitle: 'Co-Host',
    gender: 'female',
    age: 'middle_aged',
    accent: 'British',
    archetype: 'Bright & Confident Co-Host',
    tagline: 'Sharp studio commentary for mode intros, rules, Cup results, and PBs.',
    voiceId: 'Xb7hH8MSUJpSbSDYk0k2',
    voiceName: 'Alice - Clear, Engaging Educator',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.50,
      similarity_boost: 0.80,
      style: 0.30,
      use_speaker_boost: true,
    },
    categories: [
      'explain_solo_* (female split)',
      'explain_duel_* (female split)',
      'explain_twist_* (female split)',
      'explain_custom_* (female split)',
      'explain_feature_invite',
      'explain_feature_challenges',
      'explain_feature_dojo',
      'explain_feature_rankings',
      'explain_feature_career',
      'welcome_first_visit (female)',
      'cup_ceremony_winner (female)',
      'cup_ceremony_close (female)',
      'hype_pb (female)',
      'roast_close_loss (female)',
      'boss_win / boss_lose (female)',
    ],
  },
  roaster: {
    id: 'roaster',
    name: 'Roaster',
    roleTitle: 'Roaster & Gremlin',
    gender: 'male',
    age: 'middle_aged',
    accent: 'American',
    archetype: 'Sarcastic Deadpan Trickster',
    tagline: 'Deadpan bot-loss burns and mischievous Daily Troll Gremlin pranks.',
    voiceId: 'N2lVS1w4EtoT3dr4eOWO',
    voiceName: 'Callum - Husky Trickster',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.40,
      similarity_boost: 0.80,
      style: 0.40,
      use_speaker_boost: true,
    },
    categories: [
      'roast_lost_bot (male)',
      'roast_lost_player (male)',
      'roast_solo_fail (male)',
      'roast_sudden_death (male)',
      'roast_tug_lose (male)',
      'roast_steal (male)',
      'explain_troll_daily',
      'gremlin_* (all pranks)',
      'gremlin_win / gremlin_lose (male)',
      'friend_intro / friend_win (male)',
    ],
  },
  trashtalker: {
    id: 'trashtalker',
    name: 'Trash-Talker',
    roleTitle: 'Trash-Talker',
    gender: 'female',
    age: 'young',
    accent: 'American',
    archetype: 'Savage & Playful Rival',
    tagline: 'Unfiltered 1v1 roasts, timeout chirps, and ruthless rematch banter.',
    voiceId: 'FGY2WhTYpPnrIDTdsKH5',
    voiceName: 'Laura - Enthusiast, Quirky Attitude',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.35,
      similarity_boost: 0.80,
      style: 0.45,
      use_speaker_boost: true,
    },
    categories: [
      'roast_lost_player (female)',
      'roast_lost_bot (female)',
      'roast_solo_fail (female)',
      'roast_sudden_death (female)',
      'rank_down (female)',
      'roast_tug_lose (female)',
      'roast_steal (female)',
      'gremlin_win / gremlin_lose (female)',
      'friend_intro / friend_win (female)',
    ],
  },
  hypeman: {
    id: 'hypeman',
    name: 'Hype Man',
    roleTitle: 'Hype Man',
    gender: 'male',
    age: 'young',
    accent: 'Australian',
    archetype: 'High-Voltage Arena Hype',
    tagline: 'Loud, explosive celebrations for wins, streaks, Top 5, and #1 crowns.',
    voiceId: 'IKne3meq5aSn9XLyUdCD',
    voiceName: 'Charlie - Deep, Confident, Energetic',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.35,
      similarity_boost: 0.80,
      style: 0.50,
      use_speaker_boost: true,
    },
    categories: [
      'taunt_start (male)',
      'hype_win (male)',
      'hype_pb (male)',
      'hype_streak (male)',
      'hype_top5 (male)',
      'hype_rank1 (male)',
      'rank_up (male)',
      'hype_tug_win (male)',
      'hype_steal (male)',
      'friend_respect (male)',
    ],
  },
  hypequeen: {
    id: 'hypequeen',
    name: 'Hype Queen',
    roleTitle: 'Hype Queen',
    gender: 'female',
    age: 'young',
    accent: 'American',
    archetype: 'Playful & Energetic Cheer Captain',
    tagline: 'Electric hype for wins, streaks, combos, and rank promotions.',
    voiceId: 'cgSgspJ2msm6clMCkdW9',
    voiceName: 'Jessica - Playful, Bright, Warm',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.38,
      similarity_boost: 0.80,
      style: 0.45,
      use_speaker_boost: true,
    },
    categories: [
      'taunt_start (female)',
      'hype_win (female)',
      'hype_pb (female)',
      'hype_streak (female)',
      'hype_top5 (female)',
      'hype_rank1 (female)',
      'rank_up (female)',
      'hype_tug_win (female)',
      'hype_steal (female)',
      'friend_respect (female)',
    ],
  },
  coach: {
    id: 'coach',
    name: 'Coach',
    roleTitle: 'Coach',
    gender: 'male',
    age: 'old',
    accent: 'American',
    archetype: 'Calm Veteran Mentor',
    tagline: 'Steady encouragement on near misses, rank drops, and one-more-try runs.',
    voiceId: 'pqHfZKP75CvOlQylNhV4',
    voiceName: 'Bill - Wise, Mature, Balanced',
    modelId: 'eleven_multilingual_v2',
    settings: {
      stability: 0.65,
      similarity_boost: 0.80,
      style: 0.20,
      use_speaker_boost: true,
    },
    categories: [
      'roast_close_loss (male)',
      'rank_down (male)',
      'roast_solo_fail (male encouragement)',
      'cup_ceremony_close (male)',
    ],
  },
};

export const CAST_IDS = Object.keys(VOICE_CAST);

// =============================================================================
// 2. SFX & STINGS CONFIGURATION (exact existing paths so game code barely changes)
// =============================================================================
export const SFX_SPECS = [
  {
    id: 'sfx:key_correct_1',
    relOut: 'audio/sfx/key_correct_1.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.14,
    lufs: -21,
    channels: 1,
    promptInfluence: 0.45,
    prompt: 'Single very soft muted creamy mechanical keyboard keycap press click, warm subtle thock, short clean tactile UI sound, no echo, no background noise',
  },
  {
    id: 'sfx:key_correct_2',
    relOut: 'audio/sfx/key_correct_2.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.14,
    lufs: -21,
    channels: 1,
    promptInfluence: 0.45,
    prompt: 'Single gentle low-volume lubed mechanical keyboard switch tap, slightly warmer pitch than standard click, soft non-fatiguing tactile typing sound, dry studio',
  },
  {
    id: 'sfx:key_correct_3',
    relOut: 'audio/sfx/key_correct_3.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.14,
    lufs: -21,
    channels: 1,
    promptInfluence: 0.45,
    prompt: 'Single crisp soft mechanical keyboard key press with subtle woody thock, very short clean game typing feedback, pleasant and quiet, no reverb',
  },
  {
    id: 'sfx:key_wrong',
    relOut: 'audio/sfx/key_wrong.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.28,
    lufs: -17,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Short muted game UI wrong key error thud and gentle low buzzer blip, clean modern arcade feedback, non-harsh, dry',
  },
  {
    id: 'sfx:combo_tick',
    relOut: 'audio/sfx/combo_tick.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.28,
    lufs: -18,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Short bright sparkling ascending crystalline marimba UI chime for combo milestone in a sleek speed typing game, clean and crisp',
  },
  {
    id: 'sfx:countdown',
    relOut: 'audio/sfx/countdown.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.30,
    lufs: -17,
    channels: 1,
    promptInfluence: 0.55,
    prompt: 'Crisp clean racing game countdown beep tone, single modern electronic woodblock synth ping, punchy and tight, no reverb tail',
  },
  {
    id: 'sfx:countdown_go',
    relOut: 'audio/sfx/countdown_go.mp3',
    durationSec: 0.8,
    trimMaxSec: 0.65,
    lufs: -16,
    channels: 1,
    promptInfluence: 0.55,
    prompt: 'Energetic bright arcade racing start GO chime, crisp triumphant high dual-tone electronic bell chord, punchy and exciting',
  },
  {
    id: 'sfx:tick_last5',
    relOut: 'audio/sfx/tick_last5.mp3',
    durationSec: 0.5,
    trimMaxSec: 0.22,
    lufs: -18,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Urgent crisp stopwatch countdown warning tick, subtle tense game timer click-beep, short and clean',
  },
  {
    id: 'sfx:finish',
    relOut: 'audio/sfx/finish.mp3',
    durationSec: 1.0,
    trimMaxSec: 0.90,
    lufs: -17,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Clean triumphant race finish line chime, bright modern video game completion flourish with warm bell shimmer',
  },
  {
    id: 'sfx:elo_up',
    relOut: 'audio/sfx/elo_up.mp3',
    durationSec: 0.8,
    trimMaxSec: 0.72,
    lufs: -17,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Upbeat ascending two-note glassy synth chime for rating points gained in a competitive esports UI, crisp and rewarding',
  },
  {
    id: 'sfx:elo_down',
    relOut: 'audio/sfx/elo_down.mp3',
    durationSec: 0.8,
    trimMaxSec: 0.72,
    lufs: -18,
    channels: 1,
    promptInfluence: 0.5,
    prompt: 'Soft descending two-note muted synth tone for slight rating drop in a modern game UI, gentle and clean',
  },
  {
    id: 'sfx:rank_up',
    relOut: 'audio/sfx/rank_up.mp3',
    durationSec: 1.8,
    trimMaxSec: 1.75,
    lufs: -17,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Epic gleaming competitive game rank promotion fanfare, bright rising synth brass and chime arpeggio, celebratory and crisp',
  },
  {
    id: 'sfx:rank_down',
    relOut: 'audio/sfx/rank_down.mp3',
    durationSec: 1.4,
    trimMaxSec: 1.35,
    lufs: -18,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Short dramatic descending low synth chord for rank tier demotion in a competitive game, clean studio finish',
  },
  {
    id: 'sfx:crowd_cheer',
    relOut: 'audio/sfx/crowd_cheer.mp3',
    durationSec: 2.5,
    trimMaxSec: 2.45,
    lufs: -18,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Enthusiastic esports arena crowd cheering and clapping burst for tournament champion ceremony, clean upbeat celebration',
  },
  // Result Stings (1.5 - 3.0s)
  {
    id: 'sting:win',
    relOut: 'audio/music/win.mp3',
    durationSec: 2.4,
    trimMaxSec: 2.35,
    lufs: -18,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Short triumphant upbeat arcade esports victory jingle sting, punchy bright synth chords and sparkling arpeggio flourish, crisp ending',
  },
  {
    id: 'sting:lose',
    relOut: 'audio/music/lose.mp3',
    durationSec: 2.2,
    trimMaxSec: 2.15,
    lufs: -18,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Short playful sarcastic game defeat jingle sting, descending warm retro synth brass cadence, clean studio ending',
  },
  {
    id: 'sting:pb',
    relOut: 'audio/music/pb.mp3',
    durationSec: 2.6,
    trimMaxSec: 2.55,
    lufs: -18,
    channels: 2,
    promptInfluence: 0.5,
    prompt: 'Exciting sparkling new personal best record fanfare jingle, bright fast rising synth chime arpeggio with heroic chord resolution',
  },
];

// =============================================================================
// 3. FEATURED MUSIC LOOPS (Try ElevenLabs Music API first, fallback to seamless SFX loop)
// =============================================================================
export const MUSIC_SPECS = [
  {
    id: 'music:chill-lofi',
    relOut: 'audio/music/chill-lofi.mp3',
    musicLengthMs: 30000,
    fallbackLoopSec: 22,
    lufs: -21,
    prompt: 'Calm warm instrumental lo-fi chillhop menu background music loop, soft Rhodes electric piano chords, subtle vinyl warmth, gentle mellow beat at 78 BPM, no vocals, seamless game lobby vibe',
  },
  {
    id: 'music:battle-mode',
    relOut: 'audio/music/battle-mode.mp3',
    musicLengthMs: 30000,
    fallbackLoopSec: 22,
    lufs: -21,
    prompt: 'Upbeat energetic instrumental electronic synthwave arcade race background music loop, driving clean bassline, crisp fast percussion at 142 BPM, exciting competitive typing battle vibe, no vocals',
  },
];

// =============================================================================
// 4. BUILD COMPLETE VOICE LINE CATALOG (270 lines across all 124 categories)
//    - Every rule in ruleDefinitions.json (46) verbatim
//    - Every feature in featureExplainers.json (7 unique; Cup reuses explain_cup_daily) verbatim
//    - Every Friend Taunt in friendTaunts.json (50) verbatim, split M + F
//    - Previously TO RECORD lines (`mouse_only_keyboard_off`, `explain_feature_ranked`)
//    - Every multi-line category split across Male + Female cast members
// =============================================================================
function buildVoiceLines() {
  const rules = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src', 'shared', 'ruleDefinitions.json'), 'utf8')
  );
  const features = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src', 'shared', 'featureExplainers.json'), 'utf8')
  );
  const taunts = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src', 'shared', 'friendTaunts.json'), 'utf8')
  );

  const lines = [];
  const add = (characterId, category, idx, text, extra = {}) => {
    lines.push({
      id: `${characterId}:${category}:${idx}`,
      characterId,
      category,
      text: text.trim(),
      ...extra,
    });
  };

  // A. All 46 Rule Explainers (exact script from ruleDefinitions.json)
  // Gremlin rule -> roaster (Callum). Others alternate Announcer (M) & Co-Host (F).
  let ruleToggle = 0;
  for (const rule of rules) {
    let charId;
    if (rule.voiceCharacter === 'gremlin' || rule.explainerClipId === 'explain_troll_daily') {
      charId = 'roaster';
    } else if (rule.explainerClipId === 'explain_cup_daily') {
      charId = 'announcer';
    } else {
      charId = ruleToggle % 2 === 0 ? 'announcer' : 'cohost';
      ruleToggle++;
    }
    add(charId, rule.explainerClipId, 1, rule.explainerScript);
  }

  // B. All 7 non-reused Feature Explainers (including previously TO RECORD explain_feature_ranked!)
  const featureVoiceMap = {
    ranked: 'announcer',
    sprint: 'announcer',
    invite: 'cohost',
    challenges: 'cohost',
    dojo: 'cohost',
    rankings: 'cohost',
    career: 'cohost',
  };
  for (const feat of features) {
    if (feat.reusesRuleClip) continue;
    const charId = featureVoiceMap[feat.featureId] ?? 'cohost';
    add(charId, feat.explainerClipId, 1, feat.explainerScript);
  }

  // C. Previously TO RECORD warning line
  add('announcer', 'mouse_only_keyboard_off', 1, 'Mouse only. Your keyboard is off.');

  // D. Countdown (Announcer — crisp, punchy, zero lag)
  add('announcer', 'countdown_5', 1, 'Five!');
  add('announcer', 'countdown_4', 1, 'Four!');
  add('announcer', 'countdown_3', 1, 'Three!');
  add('announcer', 'countdown_2', 1, 'Two!');
  add('announcer', 'countdown_1', 1, 'One!');
  add('announcer', 'countdown_go', 1, 'GO!');

  // E. All 17 Round & Match Result calls (Announcer)
  for (const [cat, script] of Object.entries(ROUND_AND_MATCH_RESULT_SCRIPTS)) {
    add('announcer', cat, 1, script);
  }

  // F. Welcome First Visit (1 Female Co-Host + 1 Male Announcer)
  add(
    'cohost',
    'welcome_first_visit',
    1,
    'Welcome to AtoZ 1v1! Race from A to Z across Daily Solo, live 1v1 duels, Boss Twists, Gremlin pranks, and the 24-hour Daily Cup. Pick a mode and show the leaderboard what your hands can do.'
  );
  add(
    'announcer',
    'welcome_first_visit',
    2,
    'Welcome to the arena! Twenty-six letters stand between you and glory. Jump into Today\'s Solo, head-to-head 1v1s, Daily Twists, Gremlin Troll runs, or the Daily Cup — hands on the keyboard!'
  );

  // G. Cup Ceremony (split Male + Female)
  add(
    'announcer',
    'cup_ceremony_winner',
    1,
    'LADIES AND GENTLEMEN, YOUR DAILY CUP CHAMPION! Flawless bracket, ice-cold fingers, and the gold trophy is officially yours!'
  );
  add(
    'cohost',
    'cup_ceremony_winner',
    2,
    'You did it — champion of the Daily Cup! Outlasted the groups, conquered the playoffs, and claimed the crown in style.'
  );
  add(
    'cohost',
    'cup_ceremony_close',
    1,
    'So close to the Daily Cup trophy! Incredible bracket run — hold your head high and come back swinging tomorrow.'
  );
  add(
    'coach',
    'cup_ceremony_close',
    2,
    'Tough finish at the wire, champ. You went deep into the bracket — rest those hands and take the crown tomorrow.'
  );

  // H. Match Start Hype (`taunt_start` — 3 Male Hype Man + 3 Female Hype Queen)
  const tauntStartLines = [
    ['hypeman', 'Lock in right now! Twenty-six letters, zero mercy — let\'s fly!'],
    ['hypequeen', 'Fingers ready? Show this arena what pure typing speed looks like!'],
    ['hypeman', 'Lights up, hands down — time to melt this keyboard!'],
    ['hypequeen', 'Let\'s go! Clean rhythm, fast hands, and straight to the top!'],
    ['hypeman', 'All eyes on the board! Give me a highlight reel run right here!'],
    ['hypequeen', 'Deep breath, sharp focus — go own every single letter!'],
  ];
  tauntStartLines.forEach(([c, t], i) => add(c, 'taunt_start', i + 1, t));

  // I. Wins (`hype_win` — 4 Male Hype Man + 4 Female Hype Queen)
  const hypeWinLines = [
    ['hypeman', 'BOOM! Packaged, shipped, and delivered a massive victory!'],
    ['hypequeen', 'Clean sweep! Your fingers just made that look effortless!'],
    ['hypeman', 'Unreal pace! Somebody check that keyboard, it is smoking!'],
    ['hypequeen', 'YES! Flawless rhythm from A to Z — total domination!'],
    ['hypeman', 'Pure speed diff! Step up next challenger, nobody is safe!'],
    ['hypequeen', 'That was electric! You left them in the dust before letter M!'],
    ['hypeman', 'Absolute clinic! Fast hands, cold nerves, huge win!'],
    ['hypequeen', 'Locked in and unstoppable! That win belongs in the highlight reel!'],
  ];
  hypeWinLines.forEach(([c, t], i) => add(c, 'hype_win', i + 1, t));

  // J. Loss vs Human (`roast_lost_player` — 5 Female Trash-Talker + 3 Male Roaster)
  const roastPlayerLines = [
    ['trashtalker', 'Ooh, rough! They finished the whole alphabet while you were still hunting for M!'],
    ['roaster', 'Respectfully... your keyboard just applied for a transfer to a faster desk.'],
    ['trashtalker', 'Yikes! Did you unplug your hands halfway through? Hit rematch immediately!'],
    ['roaster', 'They typed A to Z and you typed an apology letter. Run it back.'],
    ['trashtalker', 'Ouch, cooked on live replay! Don\'t let them walk away with that win!'],
    ['roaster', 'Statistically speaking, that was a bold choice to type in slow motion.'],
    ['trashtalker', 'Oh no, they didn\'t even break a sweat! Shake it off and steal the rematch!'],
    ['trashtalker', 'Pretend nobody saw that clip and queue right back up — you owe them one!'],
  ];
  roastPlayerLines.forEach(([c, t], i) => add(c, 'roast_lost_player', i + 1, t));

  // K. Loss vs Bot (`roast_lost_bot` — 5 Male Roaster + 3 Female Trash-Talker)
  const roastBotLines = [
    ['roaster', 'Hold on... you really just lost to a bot? A literal toaster with Wi-Fi?'],
    ['trashtalker', 'No way! Forty lines of code just stole your lunch money!'],
    ['roaster', 'Humanity put you in the starting lineup, and you got out-typed by a script.'],
    ['trashtalker', 'Beep boop — that\'s bot for "hit the practice range and try again!"'],
    ['roaster', 'The bot doesn\'t even have fingers and it still crossed the finish line first.'],
    ['trashtalker', 'Delete the replay! We are NOT letting the robots frame this win on their wall!'],
    ['roaster', 'Good news: the machines aren\'t taking over because they\'re smart. You just typed slow.'],
    ['roaster', 'That bot is adding your name to its resume right now. Get your revenge.'],
  ];
  roastBotLines.forEach(([c, t], i) => add(c, 'roast_lost_bot', i + 1, t));

  // L. Close Loss (`roast_close_loss` — 3 Male Coach + 3 Female Co-Host)
  const closeLossLines = [
    ['coach', 'Off by a heartbeat. You had the pace — tighten one keystroke and that win is yours.'],
    ['cohost', 'A photo finish! Literally a blink separated you from taking that round!'],
    ['coach', 'That close means you\'re right there. Keep your rhythm steady and run it back.'],
    ['cohost', 'Oh, that stings! You had them on the ropes all the way to Z!'],
    ['coach', 'One tiny stumble at the wire — shake out your hands, the next run is yours.'],
    ['cohost', 'Fractions of a second! One cleaner transition and you flip that result easily.'],
  ];
  closeLossLines.forEach(([c, t], i) => add(c, 'roast_close_loss', i + 1, t));

  // M. Solo Fail / Timeout (`roast_solo_fail` — 2 Roaster M + 2 Trash-Talker F + 2 Coach M)
  const soloFailLines = [
    ['roaster', 'Time\'s up. Were you racing the alphabet or writing a short novel?'],
    ['trashtalker', 'Clock hit zero! The timer doesn\'t even have hands and it still beat you!'],
    ['coach', 'Out of time on that one. Breathe, keep your eyes one letter ahead, and go again.'],
    ['roaster', 'That wasn\'t a speedrun, that was a scenic stroll through the keyboard.'],
    ['trashtalker', 'Stalled out before Z! Stretch those fingers and show that clock who\'s boss!'],
    ['coach', 'Clock caught you at the end. You know the pattern now — give it one more clean shot.'],
  ];
  soloFailLines.forEach(([c, t], i) => add(c, 'roast_solo_fail', i + 1, t));

  // N. Sudden Death (`roast_sudden_death` — 3 Roaster M + 3 Trash-Talker F)
  const suddenDeathLines = [
    ['roaster', 'One wrong key and poof — instant deletion. Sudden Death has zero sympathy.'],
    ['trashtalker', 'BZZT! One tiny slip and your entire run evaporated! Brutal!'],
    ['roaster', 'You sneezed on the wrong key and got escorted straight out of the arena.'],
    ['trashtalker', 'Oh no, you tripped on THAT letter?! Shake it off and run it clean!'],
    ['roaster', 'Instant knockout. Not even a yellow card — straight back to letter A.'],
    ['trashtalker', 'Zero chill from Sudden Death! Slow down two percent and nail every key!'],
  ];
  suddenDeathLines.forEach(([c, t], i) => add(c, 'roast_sudden_death', i + 1, t));

  // O. Personal Best (`hype_pb` — 2 Co-Host F + 2 Hype Man M + 2 Hype Queen F)
  const hypePbLines = [
    ['cohost', 'New Personal Best! You just shaved precious time off your all-time record!'],
    ['hypeman', 'NEW PB ALERT! Past you just got retired on the spot!'],
    ['hypequeen', 'Personal best smashed! You are leveling up right before our eyes!'],
    ['cohost', 'Fastest run you have ever posted — lock that time into the history books!'],
    ['hypeman', 'WHOA! Somebody nerf those fingers, that new personal best is unreal!'],
    ['hypequeen', 'Certified speed demon! That PB is going straight to the top of your Career!'],
  ];
  hypePbLines.forEach(([c, t], i) => add(c, 'hype_pb', i + 1, t));

  // P. Rank Up (`rank_up` — 6 tier-matched + 2 generic, 4 Hype Man M + 4 Hype Queen F)
  const rankUpLines = [
    ['hypeman', 'Promoted to Silver! Let\'s go, the climb is officially on!'],
    ['hypequeen', 'Promoted to Gold! Shiny new badge and serious big-league speed!'],
    ['hypeman', 'Promoted to Platinum! Okay, now we are seriously cooking!'],
    ['hypequeen', 'Promoted to Diamond! Ice-cold fingers and pure elite accuracy!'],
    ['hypeman', 'Promoted to Master! The entire lobby is checking your name right now!'],
    ['hypequeen', 'GRANDMASTER! Bow down — we have an absolute typing legend in the arena!'],
    ['hypeman', 'RANK UP! Straight up the ladder like an express elevator!'],
    ['hypequeen', 'Promotion locked in! Keep stacking wins — nobody can slow you down!'],
  ];
  rankUpLines.forEach(([c, t], i) => add(c, 'rank_up', i + 1, t));

  // Q. Rank Down (`rank_down` — 3 Coach M + 3 Trash-Talker F)
  const rankDownLines = [
    ['coach', 'Slipped down a tier. Happens to every competitor — reset and climb right back.'],
    ['trashtalker', 'Oof, demoted! Pack a tiny suitcase, we are winning those points right back!'],
    ['coach', 'Temporary drop, nothing more. Focus on clean accuracy and the rating returns.'],
    ['trashtalker', 'Slippery ladder today! Pretend that never happened and queue the revenge match!'],
    ['coach', 'Every great comeback starts with a tough loss. Take a breath and go again.'],
    ['trashtalker', 'Down a rung — good news is the comeback arc is about to go crazy!'],
  ];
  rankDownLines.forEach(([c, t], i) => add(c, 'rank_down', i + 1, t));

  // R. Streaks (`hype_streak` — 3 Hype Man M + 3 Hype Queen F)
  const streakLines = [
    ['hypeman', 'Streak is alive! Don\'t you dare let that flame go out!'],
    ['hypequeen', 'Another day, another win! That daily streak is looking unstoppable!'],
    ['hypeman', 'Pure consistency! Showing up every day and torching the board!'],
    ['hypequeen', 'On fire! Keep that streak climbing — nobody matches your rhythm!'],
    ['hypeman', 'Locked in day after day! That streak badge is shining bright!'],
    ['hypequeen', 'Unbroken momentum! Come back tomorrow and keep the fire rolling!'],
  ];
  streakLines.forEach(([c, t], i) => add(c, 'hype_streak', i + 1, t));

  // S. Rank #1 (`hype_rank1` — 3 Hype Man M + 3 Hype Queen F)
  const rank1Lines = [
    ['hypeman', 'NUMBER ONE ON THE BOARD! Nobody can touch that time today!'],
    ['hypequeen', 'Rank one secured! Take the crown — everyone else is chasing your ghost!'],
    ['hypeman', 'TOP OF THE LEADERBOARD! Absolute perfection from start to finish!'],
    ['hypequeen', 'First place! You just set the benchmark for the whole arena!'],
    ['hypeman', 'King of the hill! That number one time is going to stand tall!'],
    ['hypequeen', 'Gold medal speed! Straight to the number one spot without blinking!'],
  ];
  rank1Lines.forEach(([c, t], i) => add(c, 'hype_rank1', i + 1, t));

  // T. Top 5 (`hype_top5` — 3 Hype Man M + 3 Hype Queen F)
  const top5Lines = [
    ['hypeman', 'TOP FIVE! You are officially running with the fastest hands in the game!'],
    ['hypequeen', 'Top five finish! Elite pace — one more push and number one is in reach!'],
    ['hypeman', 'Broke into the Top Five! Big-time speed on a stacked board!'],
    ['hypequeen', 'Top five locked in! Your name belongs right up there with the heavy hitters!'],
    ['hypeman', 'Massive run — straight into the Top Five! Keep that heat coming!'],
    ['hypequeen', 'So fast! Top five today, and the podium is calling your name!'],
  ];
  top5Lines.forEach(([c, t], i) => add(c, 'hype_top5', i + 1, t));

  // U. Tug & Steal (4 lines each: 2M + 2F)
  const tugWin = [
    ['hypeman', 'You dragged that rope straight across the line! Total Tug of War domination!'],
    ['hypequeen', 'Pure pulling power! Every letter yanked them closer to defeat!'],
    ['hypeman', 'Unstoppable momentum! They never stood a chance in Tug of War!'],
    ['hypequeen', 'Rope claimed, match won! Flawless pressure from start to finish!'],
  ];
  tugWin.forEach(([c, t], i) => add(c, 'hype_tug_win', i + 1, t));

  const tugLose = [
    ['roaster', 'They dragged you across the arena floor without even spilling their coffee.'],
    ['trashtalker', 'Pulled right over the line! Dig your heels in and yank it back next match!'],
    ['roaster', 'Tug of War loss — next time maybe hold onto the rope with both hands.'],
    ['trashtalker', 'Oof, out-pulled at the finish! Hit rematch and drag them right back!'],
  ];
  tugLose.forEach(([c, t], i) => add(c, 'roast_tug_lose', i + 1, t));

  const stealWin = [
    ['hypeman', 'STOLEN! You snatched their letters right out from under their fingers!'],
    ['hypequeen', 'Grand theft alphabet! Cleanest steal on the board today!'],
    ['hypeman', 'You raided their sequence and ran away with the win! Cold-blooded!'],
    ['hypequeen', 'Every key stolen, every point yours — highway robbery at top speed!'],
  ];
  stealWin.forEach(([c, t], i) => add(c, 'hype_steal', i + 1, t));

  const stealLose = [
    ['roaster', 'They cleaned out your alphabet like a clearance sale. Guard your keys!'],
    ['trashtalker', 'Robbed in broad daylight! Run it back and steal every letter right back!'],
    ['roaster', 'Your letters just switched sides mid-race. Painful stuff.'],
    ['trashtalker', 'Wait, they took half your board?! Lock in and take revenge next round!'],
  ];
  stealLose.forEach(([c, t], i) => add(c, 'roast_steal', i + 1, t));

  // V. Boss AURA-9 (`boss_win` 4 lines, `boss_lose` 4 lines — split Co-Host F + Announcer M)
  const bossWinScripts = CHARACTER_BANKS.aura9.boss_win.slice(0, 4);
  bossWinScripts.forEach((t, i) => {
    add(i % 2 === 0 ? 'cohost' : 'announcer', 'boss_win', i + 1, t);
  });
  const bossLoseScripts = CHARACTER_BANKS.aura9.boss_lose.slice(0, 4);
  bossLoseScripts.forEach((t, i) => {
    add(i % 2 === 0 ? 'cohost' : 'announcer', 'boss_lose', i + 1, t);
  });

  // W. Daily Troll / Gremlin (all 19 prank categories + 4 win + 4 lose)
  const gremlinBank = CHARACTER_BANKS.gremlin;
  for (const [cat, arr] of Object.entries(gremlinBank)) {
    if (cat === 'gremlin_win' || cat === 'gremlin_lose') continue;
    // Take 1 crisp signature line per prank category (19 prank categories -> 19 lines)
    add('roaster', cat, 1, arr[0]);
  }
  gremlinBank.gremlin_win.slice(0, 4).forEach((t, i) => {
    add(i % 2 === 0 ? 'roaster' : 'trashtalker', 'gremlin_win', i + 1, t);
  });
  gremlinBank.gremlin_lose.slice(0, 4).forEach((t, i) => {
    add(i % 2 === 0 ? 'roaster' : 'trashtalker', 'gremlin_lose', i + 1, t);
  });

  // X. ALL 50 Friend Trash Talk lines verbatim from friendTaunts.json (split Male + Female!)
  const friendIdxByCharCat = new Map();
  taunts.forEach((taunt, i) => {
    let charId;
    if (taunt.category === 'friend_respect') {
      charId = i % 2 === 0 ? 'hypeman' : 'hypequeen';
    } else {
      charId = i % 2 === 0 ? 'roaster' : 'trashtalker';
    }
    const key = `${charId}:${taunt.category}`;
    const idx = (friendIdxByCharCat.get(key) ?? 0) + 1;
    friendIdxByCharCat.set(key, idx);
    add(charId, taunt.category, idx, taunt.text, { tauntId: taunt.id });
  });

  return lines;
}

// =============================================================================
// 5. HELPERS: .env key reader, archiving, HTTP with 429 backoff, ffmpeg loudnorm
// =============================================================================
function readElevenLabsApiKey() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing D:\\atoz-desktop\\.env file with ELEVENLABS_API_KEY');
  }
  const content = fs.readFileSync(envPath, 'utf8');
  const match = content.match(/^\s*ELEVENLABS_API_KEY\s*=\s*(.+?)\s*$/m);
  if (!match || !match[1]) {
    throw new Error('ELEVENLABS_API_KEY not found in .env');
  }
  return match[1].replace(/^['"]|['"]$/g, '').trim();
}

function archiveOldAudioOnce() {
  const archiveDir = path.join(ROOT, 'audio-old');
  const audioDir = path.join(ROOT, 'public', 'audio');
  if (fs.existsSync(archiveDir)) {
    return false;
  }
  if (!fs.existsSync(audioDir)) {
    return false;
  }
  fs.cpSync(audioDir, archiveDir, { recursive: true });
  console.log('[archive] Copied legacy public/audio/ -> audio-old/ (outside build)');
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchElevenLabsBinary(url, apiKey, bodyObj, label) {
  const maxAttempts = 6;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify(bodyObj),
    });

    if (res.ok) {
      return Buffer.from(await res.arrayBuffer());
    }

    const errText = await res.text().catch(() => '');
    if (res.status === 429 || res.status >= 500) {
      const waitMs = Math.min(30_000, 1500 * Math.pow(2, attempt - 1));
      console.warn(
        `[retry] ${label} HTTP ${res.status} (attempt ${attempt}/${maxAttempts}), waiting ${waitMs}ms...`
      );
      await sleep(waitMs);
      continue;
    }

    const err = new Error(`${label} failed with HTTP ${res.status}: ${errText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  throw new Error(`${label} failed after ${maxAttempts} retries`);
}

function probeDurationMs(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    let offset = 12;
    let byteRate = 0;
    let dataBytes = 0;
    while (offset + 8 <= buf.length) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'fmt ' && offset + 8 + 12 <= buf.length) {
        byteRate = buf.readUInt32LE(offset + 16);
      } else if (chunkId === 'data') {
        dataBytes = chunkSize;
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    if (byteRate > 0 && dataBytes > 0) {
      return Math.round((dataBytes / byteRate) * 1000);
    }
  }
  return 0;
}

function normalizeAudioFile(rawPath, outPath, { lufs, channels, bitrate, trimSilence = false, trimMaxSec = null }) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const filters = [];
  if (trimSilence) {
    // Only strip true digital dead air (-65dB) from the leading edge so very soft key clicks are never wiped out
    filters.push('silenceremove=start_periods=1:start_duration=0:start_threshold=-65dB');
  }
  if (trimMaxSec && trimMaxSec > 0) {
    const fadeStart = Math.max(0.04, trimMaxSec - 0.025);
    filters.push(`atrim=0:${trimMaxSec}`);
    filters.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=0.025`);
  }
  filters.push(`loudnorm=I=${lufs}:TP=-1.5:LRA=11`);

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      rawPath,
      '-af',
      filters.join(','),
      '-ar',
      '44100',
      '-ac',
      String(channels),
      '-codec:a',
      'libmp3lame',
      '-b:a',
      bitrate,
      outPath,
    ],
    { stdio: 'pipe' }
  );
}

function normalizeToWav(rawPath, wavPath, lufs) {
  fs.mkdirSync(path.dirname(wavPath), { recursive: true });
  // Trim trailing/leading excessive dead air gently, normalize loudness to exact target LUFS,
  // and render clean 44.1kHz mono PCM WAV for exact sample-accurate sprite packing.
  const filter = [
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB',
    'areverse,silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB,areverse',
    `loudnorm=I=${lufs}:TP=-1.5:LRA=11`,
  ].join(',');
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-i',
      rawPath,
      '-af',
      filter,
      '-ar',
      '44100',
      '-ac',
      '1',
      '-c:a',
      'pcm_s16le',
      wavPath,
    ],
    { stdio: 'pipe' }
  );
}

function createSilenceWav(wavPath, durationMs) {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=mono',
      '-t',
      (durationMs / 1000).toFixed(3),
      '-c:a',
      'pcm_s16le',
      wavPath,
    ],
    { stdio: 'pipe' }
  );
}

function packCharacterSprite(charId, charEntries, wavDir, outMp3Path) {
  const GAP_MS = 180; // > 120ms sprite tail pad + 30ms end fade
  const LEAD_MS = 160;
  const silenceLead = path.join(wavDir, '_silence_lead.wav');
  const silenceGap = path.join(wavDir, '_silence_gap.wav');
  createSilenceWav(silenceLead, LEAD_MS);
  createSilenceWav(silenceGap, GAP_MS);

  const concatLines = [`file '${silenceLead.replace(/\\/g, '/')}'`];
  let cursorMs = LEAD_MS;
  const positioned = [];

  for (const item of charEntries) {
    const durMs = probeDurationMs(item.wavPath);
    positioned.push({
      ...item,
      startMs: cursorMs,
      durationMs: Math.max(120, durMs),
    });
    concatLines.push(`file '${item.wavPath.replace(/\\/g, '/')}'`);
    concatLines.push(`file '${silenceGap.replace(/\\/g, '/')}'`);
    cursorMs += durMs + GAP_MS;
  }

  const listPath = path.join(wavDir, `_concat_${charId}.txt`);
  fs.writeFileSync(listPath, concatLines.join('\n') + '\n', 'utf8');
  fs.mkdirSync(path.dirname(outMp3Path), { recursive: true });

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-ar',
      '44100',
      '-ac',
      '1',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '64k',
      outMp3Path,
    ],
    { stdio: 'pipe' }
  );

  return positioned;
}

async function getSubscriptionStatus(apiKey) {
  const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
    headers: { 'xi-api-key': apiKey },
  });
  if (!res.ok) return null;
  const d = await res.json();
  return {
    tier: d.tier,
    used: d.character_count,
    limit: d.character_limit,
    remaining: (d.character_limit ?? 0) - (d.character_count ?? 0),
  };
}

// =============================================================================
// 6. MAIN RUNNER
// =============================================================================
async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const onlyArg = args.find((a) => a.startsWith('--only='))?.split('=')[1] ?? 'all';
  const forceAll = args.includes('--force');
  const forceId = args.find((a) => a.startsWith('--force='))?.split('=')[1] ?? null;

  const shouldForce = (id) => forceAll || (forceId !== null && forceId === id);

  const voiceLines = buildVoiceLines();

  // Safety check: ensure every voice line has non-empty spoken text
  for (const line of voiceLines) {
    if (!line.text || line.text.trim().length === 0) {
      throw new Error(`Empty voice line text for ${line.id}`);
    }
  }

  const voiceChars = voiceLines.reduce((sum, l) => sum + l.text.length, 0);
  const sfxEstCredits = Math.round(
    SFX_SPECS.reduce((sum, s) => sum + s.durationSec * 40, 0)
  );
  const musicEstCredits = Math.round(
    MUSIC_SPECS.reduce((sum, m) => sum + m.fallbackLoopSec * 40, 0)
  );

  console.log('=== ElevenLabs Audio Plan ===');
  console.log(`Cast: ${CAST_IDS.length} voices (${CAST_IDS.map((id) => `${VOICE_CAST[id].name} [${VOICE_CAST[id].gender[0].toUpperCase()}]`).join(', ')})`);
  console.log(`Voice lines: ${voiceLines.length} lines (${voiceChars.toLocaleString()} chars / credits)`);
  console.log(`SFX + Stings: ${SFX_SPECS.length} files (~${sfxEstCredits.toLocaleString()} credits)`);
  console.log(`Music loops: ${MUSIC_SPECS.length} featured loops (~${musicEstCredits.toLocaleString()}-3,000 credits)`);
  console.log(`Estimated total: ~${(voiceChars + sfxEstCredits + musicEstCredits).toLocaleString()} credits`);

  if (dryRun) {
    const byChar = new Map();
    for (const l of voiceLines) {
      const cur = byChar.get(l.characterId) ?? { count: 0, chars: 0 };
      cur.count++;
      cur.chars += l.text.length;
      byChar.set(l.characterId, cur);
    }
    console.log('\nPer-character breakdown:');
    for (const id of CAST_IDS) {
      const stats = byChar.get(id) ?? { count: 0, chars: 0 };
      const c = VOICE_CAST[id];
      console.log(
        `  ${c.name.padEnd(13)} (${c.gender.padEnd(6)}, ${c.voiceName.split(' - ')[0].padEnd(8)}): ${String(stats.count).padStart(3)} lines, ${String(stats.chars).padStart(5)} chars`
      );
    }
    return;
  }

  const apiKey = readElevenLabsApiKey();
  const subBefore = await getSubscriptionStatus(apiKey);
  if (subBefore) {
    console.log(
      `[quota] Before: tier=${subBefore.tier} used=${subBefore.used}/${subBefore.limit} remaining=${subBefore.remaining}`
    );
  }

  archiveOldAudioOnce();

  const cacheRoot = path.join(ROOT, '.elevenlabs-cache');
  const rawSfxDir = path.join(cacheRoot, 'raw-sfx');
  const rawMusicDir = path.join(cacheRoot, 'raw-music');
  const rawVoiceDir = path.join(cacheRoot, 'raw-voice');
  const wavVoiceDir = path.join(cacheRoot, 'wav-voice');
  fs.mkdirSync(rawSfxDir, { recursive: true });
  fs.mkdirSync(rawMusicDir, { recursive: true });
  fs.mkdirSync(rawVoiceDir, { recursive: true });
  fs.mkdirSync(wavVoiceDir, { recursive: true });

  // ---------------------------------------------------------------------------
  // A. GENERATE SFX & RESULT STINGS
  // ---------------------------------------------------------------------------
  if (onlyArg === 'all' || onlyArg === 'sfx') {
    console.log(`\n[sfx] Processing ${SFX_SPECS.length} SFX & result stings...`);
    for (let i = 0; i < SFX_SPECS.length; i++) {
      const spec = SFX_SPECS[i];
      const safeName = spec.id.replace(/[^a-z0-9_-]/gi, '_');
      const rawPath = path.join(rawSfxDir, `${safeName}.mp3`);
      const outPath = path.join(ROOT, 'public', spec.relOut);
      const redo = shouldForce(spec.id);

      if (!fs.existsSync(rawPath) || redo) {
        console.log(`[sfx ${i + 1}/${SFX_SPECS.length}] Generating ${spec.id} (${spec.durationSec}s)...`);
        const buf = await fetchElevenLabsBinary(
          'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
          apiKey,
          {
            text: spec.prompt,
            duration_seconds: spec.durationSec,
            prompt_influence: spec.promptInfluence,
            model_id: 'eleven_text_to_sound_v2',
          },
          spec.id
        );
        fs.writeFileSync(rawPath, buf);
        await sleep(250);
      } else {
        console.log(`[sfx ${i + 1}/${SFX_SPECS.length}] Cached ${spec.id}, skipping API`);
      }

      normalizeAudioFile(rawPath, outPath, {
        lufs: spec.lufs,
        channels: spec.channels,
        bitrate: '128k',
        trimSilence: true,
        trimMaxSec: spec.trimMaxSec,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // B. GENERATE FEATURED MUSIC LOOPS (Try /v1/music first, fallback /v1/sound-generation loop)
  // ---------------------------------------------------------------------------
  const musicMethods = {};
  if (onlyArg === 'all' || onlyArg === 'music') {
    console.log(`\n[music] Processing ${MUSIC_SPECS.length} featured music loops...`);
    for (let i = 0; i < MUSIC_SPECS.length; i++) {
      const spec = MUSIC_SPECS[i];
      const safeName = spec.id.replace(/[^a-z0-9_-]/gi, '_');
      const rawPath = path.join(rawMusicDir, `${safeName}.mp3`);
      const outPath = path.join(ROOT, 'public', spec.relOut);
      const redo = shouldForce(spec.id);

      if (!fs.existsSync(rawPath) || redo) {
        let generatedVia = null;
        try {
          console.log(`[music ${i + 1}/${MUSIC_SPECS.length}] Trying ElevenLabs Music API for ${spec.id}...`);
          const buf = await fetchElevenLabsBinary(
            'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128',
            apiKey,
            {
              prompt: spec.prompt,
              music_length_ms: spec.musicLengthMs,
              force_instrumental: true,
              model_id: 'music_v1',
            },
            `${spec.id} (music)`
          );
          fs.writeFileSync(rawPath, buf);
          generatedVia = 'elevenlabs-music-v1';
        } catch (err) {
          console.warn(
            `[music] ElevenLabs /v1/music unavailable (${err.message.slice(0, 120)}); falling back to /v1/sound-generation loop=true`
          );
          const buf = await fetchElevenLabsBinary(
            'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
            apiKey,
            {
              text: spec.prompt,
              duration_seconds: spec.fallbackLoopSec,
              loop: true,
              prompt_influence: 0.45,
              model_id: 'eleven_text_to_sound_v2',
            },
            `${spec.id} (sfx-loop)`
          );
          fs.writeFileSync(rawPath, buf);
          generatedVia = 'elevenlabs-sound-generation-loop';
        }
        musicMethods[spec.id] = generatedVia;
        await sleep(300);
      } else {
        console.log(`[music ${i + 1}/${MUSIC_SPECS.length}] Cached ${spec.id}, skipping API`);
        musicMethods[spec.id] = 'cached';
      }

      normalizeAudioFile(rawPath, outPath, {
        lufs: spec.lufs,
        channels: 2,
        bitrate: '128k',
        trimSilence: false,
      });
    }

    // Normalize the 4 kept selectable CC0 music loops to the exact same -21 LUFS level
    const keptCc0Tracks = [
      'audio/music/synthwave-drive.mp3',
      'audio/music/arcade-chiptune.mp3',
      'audio/music/focus-ambient.mp3',
      'audio/music/lobby.mp3',
    ];
    for (const rel of keptCc0Tracks) {
      const srcLegacy = path.join(ROOT, 'audio-old', rel.replace(/^audio\//, ''));
      const dest = path.join(ROOT, 'public', rel);
      if (fs.existsSync(srcLegacy)) {
        normalizeAudioFile(srcLegacy, dest, {
          lufs: -21,
          channels: 2,
          bitrate: '96k',
          trimSilence: false,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // C. GENERATE VOICE LINES + NORMALIZE + PACK 7 CHARACTER SPRITES + MANIFEST
  // ---------------------------------------------------------------------------
  if (onlyArg === 'all' || onlyArg === 'voice') {
    console.log(`\n[voice] Processing ${voiceLines.length} voice lines across ${CAST_IDS.length} actors...`);

    // Remove legacy cast sprite files in public/audio/voice/cast/ (safe: archived in audio-old/)
    const castOutDir = path.join(ROOT, 'public', 'audio', 'voice', 'cast');
    fs.mkdirSync(castOutDir, { recursive: true });
    for (const existing of fs.readdirSync(castOutDir)) {
      if (existing.endsWith('.mp3') && !CAST_IDS.includes(existing.replace(/\.mp3$/, ''))) {
        fs.unlinkSync(path.join(castOutDir, existing));
      }
    }

    const byChar = new Map(CAST_IDS.map((id) => [id, []]));

    for (let i = 0; i < voiceLines.length; i++) {
      const line = voiceLines[i];
      const charSpec = VOICE_CAST[line.characterId];
      const safeName = line.id.replace(/[^a-z0-9_-]/gi, '_');
      const rawPath = path.join(rawVoiceDir, `${safeName}.mp3`);
      const wavPath = path.join(wavVoiceDir, `${safeName}.wav`);
      const redo = shouldForce(line.id);

      if (!fs.existsSync(rawPath) || redo) {
        if ((i + 1) % 20 === 0 || i === 0 || i === voiceLines.length - 1) {
          console.log(`[voice ${i + 1}/${voiceLines.length}] Generating ${line.id} (${charSpec.name})...`);
        }
        const buf = await fetchElevenLabsBinary(
          `https://api.elevenlabs.io/v1/text-to-speech/${charSpec.voiceId}?output_format=mp3_44100_128`,
          apiKey,
          {
            text: line.text,
            model_id: charSpec.modelId,
            voice_settings: charSpec.settings,
          },
          line.id
        );
        fs.writeFileSync(rawPath, buf);
        await sleep(180);
      }

      if (!fs.existsSync(wavPath) || redo) {
        normalizeToWav(rawPath, wavPath, -16);
      }

      byChar.get(line.characterId).push({
        ...line,
        wavPath,
      });
    }

    const castManifest = [];
    const entriesManifest = [];

    for (const charId of CAST_IDS) {
      const charSpec = VOICE_CAST[charId];
      const charEntries = byChar.get(charId);
      const relFile = `audio/voice/cast/${charId}.mp3`;
      const outMp3Path = path.join(ROOT, 'public', relFile);

      console.log(`[pack] Packing ${charEntries.length} clips -> ${relFile}...`);
      const positioned = packCharacterSprite(charId, charEntries, wavVoiceDir, outMp3Path);

      castManifest.push({
        id: charSpec.id,
        name: charSpec.name,
        roleTitle: charSpec.roleTitle,
        gender: charSpec.gender,
        age: charSpec.age,
        accent: charSpec.accent,
        voiceId: charSpec.voiceId,
        voiceName: charSpec.voiceName,
        model: charSpec.modelId,
        file: relFile,
        lineCount: positioned.length,
      });

      for (const item of positioned) {
        entriesManifest.push({
          id: item.id,
          ...(item.tauntId ? { tauntId: item.tauntId } : {}),
          characterId: item.characterId,
          characterName: charSpec.name,
          category: item.category,
          file: relFile,
          startMs: item.startMs,
          durationMs: item.durationMs,
          caption: item.text,
          model: charSpec.modelId,
          gender: charSpec.gender,
          available: true,
        });
      }
    }

    const manifestOut = {
      version: 3,
      provider: 'elevenlabs-multilingual-v2',
      generatedAt: new Date().toISOString(),
      cast: castManifest,
      entries: entriesManifest,
    };

    const manifestPath = path.join(ROOT, 'public', 'audio', 'voice', 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifestOut, null, 2) + '\n', 'utf8');
    console.log(
      `[manifest] Wrote ${entriesManifest.length} entries across ${castManifest.length} cast sprites -> public/audio/voice/manifest.json`
    );
  }

  const subAfter = await getSubscriptionStatus(apiKey);
  if (subBefore && subAfter) {
    const spent = subAfter.used - subBefore.used;
    console.log(
      `\n[quota] After: tier=${subAfter.tier} used=${subAfter.used}/${subAfter.limit} remaining=${subAfter.remaining} (spent this run: ${spent})`
    );
  }
  if (Object.keys(musicMethods).length > 0) {
    console.log('[music] Methods used:', JSON.stringify(musicMethods));
  }
}

main().catch((err) => {
  console.error('[generate-elevenlabs-audio] ERROR:', err.message);
  process.exit(1);
});
