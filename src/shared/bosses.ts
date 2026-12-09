import { getDayNumber } from './calendar';
import { hash32 } from './rng';
import type { DailyBossSpec } from './types';

/**
 * 10 distinct Boss Bots for Daily Twist (one per Twist in the 10-twist catalog).
 */
export const DAILY_BOSSES: readonly DailyBossSpec[] = [
  {
    id: 'boss-caps-lock',
    name: 'Captain Caps Lock',
    title: 'Volume Maximum',
    accentColor: '#EF4444',
    introLine: 'I TYPE IN ALL CAPS AND I AM STILL FASTER THAN YOU.',
    playerWinLine: 'Okay fine, maybe the Shift key works too...',
    playerLoseLine: 'CAPS LOCK UNDEFEATED. CRY IN LOWERCASE.',
  },
  {
    id: 'boss-grandma',
    name: 'Grandma Typist',
    title: 'Two-Finger Legend',
    accentColor: '#A855F7',
    introLine: 'Hold on dearie, let me put my reading glasses on.',
    playerWinLine: 'Oh my, what nimble little thumbs you have today!',
    playerLoseLine: 'Out-typed by Nana. Eat your vegetables first.',
  },
  {
    id: 'boss-typo',
    name: 'Sir Typo-a-Lot',
    title: 'Duke of Stuns',
    accentColor: '#F59E0B',
    introLine: "I miss three keys a run and somehow I'm still ahead of you.",
    playerWinLine: 'Zero typos?! Impossible. Demand a recount!',
    playerLoseLine: 'Wait — I beat you WITH three stuns?!',
  },
  {
    id: 'boss-backspace',
    name: 'The Backspace Bandit',
    title: 'Phantom Key Thief',
    accentColor: '#6366F1',
    introLine: 'Touch one wrong key and your run belongs to me.',
    playerWinLine: "You didn't flinch once. Fair heist.",
    playerLoseLine: 'Stole your lead AND your dignity.',
  },
  {
    id: 'boss-lag',
    name: 'Lord Lag',
    title: 'Buffered at M',
    accentColor: '#10B981',
    introLine: 'Wait... wait... GO! Just kidding, I buffered past half the board.',
    playerWinLine: 'Zero ping in those fingers today!',
    playerLoseLine: 'Blame your keyboard latency if it makes you feel better.',
  },
  {
    id: 'boss-speedy',
    name: 'Speedy McKeyface',
    title: 'Redline Sprinter',
    accentColor: '#EC4899',
    introLine: 'Six hundred keys a minute before breakfast. Catch me.',
    playerWinLine: 'Alright, alright — take the Boss badge cleanly!',
    playerLoseLine: 'Too fast, too furious, too alphabetical.',
  },
  {
    id: 'boss-autocorrect',
    name: 'Autocorrect Andy',
    title: 'Spellcheck Chaos',
    accentColor: '#06B6D4',
    introLine: 'Ducking ready? Watch how ducking quick I clear this.',
    playerWinLine: 'Wait did autocorrect sabotage MY keys?!',
    playerLoseLine: 'I ducking corrected your whole run right there.',
  },
  {
    id: 'boss-phantom-space',
    name: 'Phantom Spacebar',
    title: 'Silent Sprinter',
    accentColor: '#8B5CF6',
    introLine: 'No labels, no mercy. I type blindfolded for fun.',
    playerWinLine: 'Okay, your muscle memory is actually terrifying.',
    playerLoseLine: 'Lost in the dark! Turn the lights back on next time.',
  },
  {
    id: 'boss-prof-qwerty',
    name: 'Professor QWERTY',
    title: 'Tenured Speed Demon',
    accentColor: '#0EA5E9',
    introLine: 'Pop quiz: alphabet in reverse, vowels doubled. Begin!',
    playerWinLine: 'A+ with extra credit. Class dismissed!',
    playerLoseLine: 'See me after class for remedial finger drills.',
  },
  {
    id: 'boss-turbo-thumbs',
    name: 'Turbo Thumbs',
    title: 'Glass-Tap Overlord',
    accentColor: '#F97316',
    introLine: 'Built for mobile chaos and desktop precision. Keep up!',
    playerWinLine: 'Whoa—those thumbs just broke the sound barrier!',
    playerLoseLine: 'Cracked screen energy beat you cleanly today.',
  },
];

export function pickBossForDay(dayKey: string): DailyBossSpec {
  const dayNumber = getDayNumber(dayKey);
  const idx =
    (((dayNumber + (hash32(dayKey) % 2)) % DAILY_BOSSES.length) + DAILY_BOSSES.length) %
    DAILY_BOSSES.length;
  return DAILY_BOSSES[idx] ?? DAILY_BOSSES[0]!;
}
