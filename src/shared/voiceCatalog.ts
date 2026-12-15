import { SKIPPED_LEGACY_VOICE_IDS, isSkippedLegacyVoiceId } from './voiceSkipList';

export interface VoiceLineEntry {
  readonly id: string;
  readonly text: string;
}

export interface UnrecordedVoiceLineEntry extends VoiceLineEntry {
  readonly status: 'TO RECORD';
}

/** All voice lines are recorded with ElevenLabs; zero unrecorded placeholders remain. */
export const VOICE_LINES_TO_RECORD: readonly UnrecordedVoiceLineEntry[] = [];

export { SKIPPED_LEGACY_VOICE_IDS, isSkippedLegacyVoiceId };

/**
 * Centralized script catalog (id + text) matching public/audio/voice/manifest.json.
 * Generated with ElevenLabs across the 7-actor cast (scripts/generate-elevenlabs-audio.mjs).
 */
export const VOICE_LINES: readonly VoiceLineEntry[] = [
  {
    "id": "announcer:explain_solo_beat_the_clock:1",
    "text": "Beat the Clock. Type Classic A to Z under today's target clock."
  },
  {
    "id": "announcer:explain_solo_reverse:1",
    "text": "Reverse. Type Z to A backward under the limit."
  },
  {
    "id": "announcer:explain_solo_double_vowels:1",
    "text": "Double Vowels. Type A to Z, hitting every vowel A E I O U twice."
  },
  {
    "id": "announcer:explain_solo_speed_ladder:1",
    "text": "Speed Ladder. Sprint A to M, then immediately run full A to Z, 39 letters."
  },
  {
    "id": "announcer:explain_solo_alphabet_sandwich:1",
    "text": "Alphabet Sandwich. Alternate outside-in: A, Z, B, Y, C, X all the way to M and N."
  },
  {
    "id": "announcer:explain_duel_random_letters:1",
    "text": "Random Letters. One-round showdown with the same shared seeded letter shuffle."
  },
  {
    "id": "announcer:explain_duel_relay:1",
    "text": "Relay 52. One-round showdown, 52 letters: A to Z forward, then straight back Z to A."
  },
  {
    "id": "announcer:explain_duel_tug_of_war:1",
    "text": "Tug of War. Best of 3: every correct letter pushes the tug bar toward victory."
  },
  {
    "id": "announcer:explain_duel_pressure:1",
    "text": "Pressure. Best of 3 Classic A to Z: fall behind and your target letters shrink."
  },
  {
    "id": "announcer:explain_duel_ranked:1",
    "text": "Ranked 1v1. Best of 3 Classic A to Z for live Elo and leaderboard rank."
  },
  {
    "id": "announcer:explain_twist_skip:1",
    "text": "Skip Twist. Every second letter only, A C E G to Y, against today's Boss."
  },
  {
    "id": "announcer:explain_twist_vowel_free:1",
    "text": "Vowel-Free Twist. Skip A E I O U, type consonants only."
  },
  {
    "id": "announcer:explain_twist_mirror:1",
    "text": "Mirror Twist. Click or tap only, keyboard flipped left to right."
  },
  {
    "id": "announcer:explain_twist_half_reverse:1",
    "text": "Half Reverse Twist. Type A to M forward, then Z down to N backward."
  },
  {
    "id": "announcer:explain_cup_daily:1",
    "text": "Daily Cup. Async 1v1 tournament bracket: race your opponent's ghost to advance."
  },
  {
    "id": "announcer:explain_custom_reverse:1",
    "text": "Custom Challenge Z to A. Type Z to A backward."
  },
  {
    "id": "announcer:explain_custom_vowel_free:1",
    "text": "Custom Challenge Vowel-free. Consonants only, skip A E I O U."
  },
  {
    "id": "announcer:explain_custom_mirror:1",
    "text": "Custom Challenge Mirror. Click or tap only, keyboard flipped left to right."
  },
  {
    "id": "announcer:explain_feature_ranked:1",
    "text": "Quick Match 1v1. Race another challenger, best of three. Win to climb the ranks."
  },
  {
    "id": "announcer:explain_feature_sprint:1",
    "text": "Solo Sprint. Just you and the clock. Type A to Z as fast as you can and beat your best."
  },
  {
    "id": "announcer:mouse_only_keyboard_off:1",
    "text": "Mouse only. Your keyboard is off."
  },
  {
    "id": "announcer:countdown_5:1",
    "text": "Five!"
  },
  {
    "id": "announcer:countdown_4:1",
    "text": "Four!"
  },
  {
    "id": "announcer:countdown_3:1",
    "text": "Three!"
  },
  {
    "id": "announcer:countdown_2:1",
    "text": "Two!"
  },
  {
    "id": "announcer:countdown_1:1",
    "text": "One!"
  },
  {
    "id": "announcer:countdown_go:1",
    "text": "GO!"
  },
  {
    "id": "announcer:round_1_win:1",
    "text": "Round one. You win."
  },
  {
    "id": "announcer:round_1_lose:1",
    "text": "Round one. You lost."
  },
  {
    "id": "announcer:round_1_draw:1",
    "text": "Round one. Draw."
  },
  {
    "id": "announcer:round_2_win:1",
    "text": "Round two. You win."
  },
  {
    "id": "announcer:round_2_lose:1",
    "text": "Round two. You lost."
  },
  {
    "id": "announcer:round_2_draw:1",
    "text": "Round two. Draw."
  },
  {
    "id": "announcer:round_3_win:1",
    "text": "Round three. You win."
  },
  {
    "id": "announcer:round_3_lose:1",
    "text": "Round three. You lost."
  },
  {
    "id": "announcer:round_3_draw:1",
    "text": "Round three. Draw."
  },
  {
    "id": "announcer:round_4_win:1",
    "text": "Round four. You win."
  },
  {
    "id": "announcer:round_4_lose:1",
    "text": "Round four. You lost."
  },
  {
    "id": "announcer:round_4_draw:1",
    "text": "Round four. Draw."
  },
  {
    "id": "announcer:round_5_win:1",
    "text": "Round five. You win."
  },
  {
    "id": "announcer:round_5_lose:1",
    "text": "Round five. You lost."
  },
  {
    "id": "announcer:round_5_draw:1",
    "text": "Round five. Draw."
  },
  {
    "id": "announcer:match_win:1",
    "text": "You win the match!"
  },
  {
    "id": "announcer:match_lose:1",
    "text": "You lost the match."
  },
  {
    "id": "announcer:welcome_first_visit:2",
    "text": "Welcome to the arena! Twenty-six letters stand between you and glory. Jump into Today's Solo, head-to-head 1v1s, Daily Twists, Gremlin Troll runs, or the Daily Cup — hands on the keyboard!"
  },
  {
    "id": "announcer:cup_ceremony_winner:1",
    "text": "LADIES AND GENTLEMEN, YOUR DAILY CUP CHAMPION! Flawless bracket, ice-cold fingers, and the gold trophy is officially yours!"
  },
  {
    "id": "announcer:boss_win:2",
    "text": "Error four-oh-four: Boss victory not found. Enjoy your badge, human."
  },
  {
    "id": "announcer:boss_win:4",
    "text": "Mainframe defeated! Updating my excuses database immediately."
  },
  {
    "id": "announcer:boss_lose:2",
    "text": "Beep boop. Translating result: skill issue detected."
  },
  {
    "id": "announcer:boss_lose:4",
    "text": "Did your human thumbs buffer on letter M? Fascinating."
  },
  {
    "id": "cohost:explain_solo_classic_sprint:1",
    "text": "Classic Sprint. Pure A to Z speedrun. No gimmicks, just raw speed."
  },
  {
    "id": "cohost:explain_solo_every_other:1",
    "text": "Every Other. Skip every second letter, A C E G to Y, in a 13-letter sprint."
  },
  {
    "id": "cohost:explain_solo_random_letters:1",
    "text": "Random Letters. Type today's seeded 26-letter shuffle under the limit."
  },
  {
    "id": "cohost:explain_solo_skip_two:1",
    "text": "Skip Two. Every third letter only: A, D, G, J, M, P, S, V, Y. Nine sharp hits."
  },
  {
    "id": "cohost:explain_solo_typo_tax:1",
    "text": "Typo Tax. Classic A to Z, no stun lock, but each wrong key adds half a second to your clock."
  },
  {
    "id": "cohost:explain_solo_countdown_sprint:1",
    "text": "Countdown Sprint. 10-second blitz: type as many A to Z letters as possible before time expires."
  },
  {
    "id": "cohost:explain_duel_handicap:1",
    "text": "Handicap Duel. Best of 3 Classic A to Z with Elo-balanced matchup pacing."
  },
  {
    "id": "cohost:explain_duel_first_to_3:1",
    "text": "First to 3. Best of 5 Classic A to Z showdown. First to 3 wins takes it."
  },
  {
    "id": "cohost:explain_duel_steal:1",
    "text": "Steal. Best of 3 Classic A to Z: every mistake gifts your opponent a free letter."
  },
  {
    "id": "cohost:explain_twist_reverse:1",
    "text": "Reverse Twist. Type Z to A backward and outpace today's Boss."
  },
  {
    "id": "cohost:explain_twist_double_vowels:1",
    "text": "Double Vowels Twist. Classic A to Z, hit every vowel A E I O U twice."
  },
  {
    "id": "cohost:explain_twist_shuffled_sprint:1",
    "text": "Shuffled Sprint Twist. Today's seeded 26-letter scramble against the Boss."
  },
  {
    "id": "cohost:explain_custom_classic:1",
    "text": "Custom Challenge A to Z. Classic A to Z sprint."
  },
  {
    "id": "cohost:explain_custom_skip:1",
    "text": "Custom Challenge Skip. Every second letter, A C E G to Y."
  },
  {
    "id": "cohost:explain_feature_invite:1",
    "text": "Invite a friend. Get a private room code, share it, and race your friend head to head."
  },
  {
    "id": "cohost:explain_feature_challenges:1",
    "text": "Challenges. Make your own A to Z race, set the rules, and dare others to beat your time."
  },
  {
    "id": "cohost:explain_feature_dojo:1",
    "text": "Bot Dojo. Practice against seven bots from Bronze to Grandmaster. Nothing to lose, so warm up here."
  },
  {
    "id": "cohost:explain_feature_rankings:1",
    "text": "Rankings. See today's top players. Finish a race to get on the board."
  },
  {
    "id": "cohost:explain_feature_career:1",
    "text": "Career. Your stats, best times and rank history, all in one place."
  },
  {
    "id": "cohost:welcome_first_visit:1",
    "text": "Welcome to AtoZ 1v1! Race from A to Z across Daily Solo, live 1v1 duels, Boss Twists, Gremlin pranks, and the 24-hour Daily Cup. Pick a mode and show the leaderboard what your hands can do."
  },
  {
    "id": "cohost:cup_ceremony_winner:2",
    "text": "You did it — champion of the Daily Cup! Outlasted the groups, conquered the playoffs, and claimed the crown in style."
  },
  {
    "id": "cohost:cup_ceremony_close:1",
    "text": "So close to the Daily Cup trophy! Incredible bracket run — hold your head high and come back swinging tomorrow."
  },
  {
    "id": "cohost:roast_close_loss:2",
    "text": "A photo finish! Literally a blink separated you from taking that round!"
  },
  {
    "id": "cohost:roast_close_loss:4",
    "text": "Oh, that stings! You had them on the ropes all the way to Z!"
  },
  {
    "id": "cohost:roast_close_loss:6",
    "text": "Fractions of a second! One cleaner transition and you flip that result easily."
  },
  {
    "id": "cohost:hype_pb:1",
    "text": "New Personal Best! You just shaved precious time off your all-time record!"
  },
  {
    "id": "cohost:hype_pb:4",
    "text": "Fastest run you have ever posted — lock that time into the history books!"
  },
  {
    "id": "cohost:boss_win:1",
    "text": "Alert! Alert! Organic fingers exceeded predicted velocity! System... mildly impressed."
  },
  {
    "id": "cohost:boss_win:3",
    "text": "Recalculating... how did a biological mammal type that quickly?! Respect logged."
  },
  {
    "id": "cohost:boss_lose:1",
    "text": "Calculation complete: Boss victorious. Upgrade your fingers and try again."
  },
  {
    "id": "cohost:boss_lose:3",
    "text": "Organic typing speed insufficient. The Daily Boss remains undefeated."
  },
  {
    "id": "roaster:explain_troll_daily:1",
    "text": "The Gremlin. Type A to Z while surviving The Gremlin's seeded pranks today."
  },
  {
    "id": "roaster:roast_lost_player:2",
    "text": "Respectfully... your keyboard just applied for a transfer to a faster desk."
  },
  {
    "id": "roaster:roast_lost_player:4",
    "text": "They typed A to Z and you typed an apology letter. Run it back."
  },
  {
    "id": "roaster:roast_lost_player:6",
    "text": "Statistically speaking, that was a bold choice to type in slow motion."
  },
  {
    "id": "roaster:roast_lost_bot:1",
    "text": "Hold on... you really just lost to a bot? A literal toaster with Wi-Fi?"
  },
  {
    "id": "roaster:roast_lost_bot:3",
    "text": "Humanity put you in the starting lineup, and you got out-typed by a script."
  },
  {
    "id": "roaster:roast_lost_bot:5",
    "text": "The bot doesn't even have fingers and it still crossed the finish line first."
  },
  {
    "id": "roaster:roast_lost_bot:7",
    "text": "Good news: the machines aren't taking over because they're smart. You just typed slow."
  },
  {
    "id": "roaster:roast_lost_bot:8",
    "text": "That bot is adding your name to its resume right now. Get your revenge."
  },
  {
    "id": "roaster:roast_solo_fail:1",
    "text": "Time's up. Were you racing the alphabet or writing a short novel?"
  },
  {
    "id": "roaster:roast_solo_fail:4",
    "text": "That wasn't a speedrun, that was a scenic stroll through the keyboard."
  },
  {
    "id": "roaster:roast_sudden_death:1",
    "text": "One wrong key and poof — instant deletion. Sudden Death has zero sympathy."
  },
  {
    "id": "roaster:roast_sudden_death:3",
    "text": "You sneezed on the wrong key and got escorted straight out of the arena."
  },
  {
    "id": "roaster:roast_sudden_death:5",
    "text": "Instant knockout. Not even a yellow card — straight back to letter A."
  },
  {
    "id": "roaster:roast_tug_lose:1",
    "text": "They dragged you across the arena floor without even spilling their coffee."
  },
  {
    "id": "roaster:roast_tug_lose:3",
    "text": "Tug of War loss — next time maybe hold onto the rope with both hands."
  },
  {
    "id": "roaster:roast_steal:1",
    "text": "They cleaned out your alphabet like a clearance sale. Guard your keys!"
  },
  {
    "id": "roaster:roast_steal:3",
    "text": "Your letters just switched sides mid-race. Painful stuff."
  },
  {
    "id": "roaster:gremlin_intro:1",
    "text": "Hehehe! Welcome to Gremlin territory! Try not to blink!"
  },
  {
    "id": "roaster:gremlin_fake_go:1",
    "text": "Psych! Haha, nope! Hold your horses, jumpy!"
  },
  {
    "id": "roaster:gremlin_rewind:1",
    "text": "Yoink! Rewind two steps, butterfingers!"
  },
  {
    "id": "roaster:gremlin_detour:1",
    "text": "Scenic detour! Hit that surprise key first!"
  },
  {
    "id": "roaster:gremlin_freeze:1",
    "text": "Ice age! Freeze right there for one second!"
  },
  {
    "id": "roaster:gremlin_shuffle:1",
    "text": "Earthquake! Good luck finding your keys now!"
  },
  {
    "id": "roaster:gremlin_upside_down:1",
    "text": "World flipped! Read upside down, genius!"
  },
  {
    "id": "roaster:gremlin_ghost_key:1",
    "text": "Boo! Ghost letter! Don't trust your eyes!"
  },
  {
    "id": "roaster:gremlin_mirror:1",
    "text": "Mirror world! Left is right now, hehehe!"
  },
  {
    "id": "roaster:gremlin_blackout_blink:1",
    "text": "Lights out! Quick blink in the dark!"
  },
  {
    "id": "roaster:gremlin_key_swap:1",
    "text": "Switcheroo! I swapped two of your keys!"
  },
  {
    "id": "roaster:gremlin_double_tap:1",
    "text": "Double tap! Hit that key twice, butterfingers!"
  },
  {
    "id": "roaster:gremlin_invisible:1",
    "text": "Poof! Invisible letter! Type it from memory!"
  },
  {
    "id": "roaster:gremlin_decoy:1",
    "text": "Ooh, shiny wrong key! Don't click the decoy!"
  },
  {
    "id": "roaster:gremlin_fake_finish:1",
    "text": "DONE! Haha, psych! You still need Z!"
  },
  {
    "id": "roaster:gremlin_shake:1",
    "text": "Rumble tumble! Try typing through an earthquake!"
  },
  {
    "id": "roaster:gremlin_tiny_text:1",
    "text": "Honey, I shrunk your alphabet! Squint harder!"
  },
  {
    "id": "roaster:gremlin_color_lie:1",
    "text": "Green means go — except when I lie, hehehe!"
  },
  {
    "id": "roaster:gremlin_slow_motion:1",
    "text": "Sloooow mooootion! Watch those letters crawl in!"
  },
  {
    "id": "roaster:gremlin_win:1",
    "text": "WAIT WHAT?! You actually beat the Gremlin?! Ugh, respect!"
  },
  {
    "id": "roaster:gremlin_win:3",
    "text": "How did you survive ALL THREE tricks?! Are you even human?!"
  },
  {
    "id": "roaster:gremlin_lose:1",
    "text": "Hehehe! Gotcha! The Gremlin wins again, better luck tomorrow!"
  },
  {
    "id": "roaster:gremlin_lose:3",
    "text": "Too slow for the chaos! The Gremlin keeps the crown today!"
  },
  {
    "id": "roaster:friend_intro:1",
    "text": "Stretch those thumbs, you are going to need them."
  },
  {
    "id": "roaster:friend_intro:2",
    "text": "Go ahead, click start. My ghost is already yawning."
  },
  {
    "id": "roaster:friend_intro:3",
    "text": "Careful, the letter Q bites when you panic."
  },
  {
    "id": "roaster:friend_intro:4",
    "text": "Hope you brought a map for the keyboard today."
  },
  {
    "id": "roaster:friend_intro:5",
    "text": "Beat my ghost and I will actually clap. Big if, though."
  },
  {
    "id": "roaster:friend_intro:6",
    "text": "Clock is ticking before we even start. Deep breath, champ."
  },
  {
    "id": "roaster:friend_intro:7",
    "text": "I typed that with one eye on snacks. Beat it if you can."
  },
  {
    "id": "roaster:friend_intro:8",
    "text": "If you choke on X Y Z, I am framing the screenshot."
  },
  {
    "id": "roaster:friend_intro:9",
    "text": "No pressure, just your entire reputation on twenty-six keys."
  },
  {
    "id": "roaster:friend_intro:10",
    "text": "Step right up and watch my ghost disappear in the distance."
  },
  {
    "id": "roaster:friend_win:1",
    "text": "Ooooh, not even close! Better luck next alphabet."
  },
  {
    "id": "roaster:friend_win:2",
    "text": "Did you forget where the letters live? Happens to the best of us."
  },
  {
    "id": "roaster:friend_win:3",
    "text": "Hold that L nice and tight, I am keeping the crown."
  },
  {
    "id": "roaster:friend_win:4",
    "text": "Wait, was that your serious run or the warm-up?"
  },
  {
    "id": "roaster:friend_win:5",
    "text": "I beat you while literally not even being online."
  },
  {
    "id": "roaster:friend_win:6",
    "text": "You got cooked by a recording. Let that sink in."
  },
  {
    "id": "roaster:friend_win:7",
    "text": "Do you need a moment? Take five and try again."
  },
  {
    "id": "roaster:friend_win:8",
    "text": "Whoa, were you typing with oven mitts on?"
  },
  {
    "id": "roaster:friend_win:9",
    "text": "You fought the alphabet and the alphabet won."
  },
  {
    "id": "roaster:friend_win:10",
    "text": "I am not even there and I still stole your lunch money."
  },
  {
    "id": "trashtalker:roast_lost_player:1",
    "text": "Ooh, rough! They finished the whole alphabet while you were still hunting for M!"
  },
  {
    "id": "trashtalker:roast_lost_player:3",
    "text": "Yikes! Did you unplug your hands halfway through? Hit rematch immediately!"
  },
  {
    "id": "trashtalker:roast_lost_player:5",
    "text": "Ouch, cooked on live replay! Don't let them walk away with that win!"
  },
  {
    "id": "trashtalker:roast_lost_player:7",
    "text": "Oh no, they didn't even break a sweat! Shake it off and steal the rematch!"
  },
  {
    "id": "trashtalker:roast_lost_player:8",
    "text": "Pretend nobody saw that clip and queue right back up — you owe them one!"
  },
  {
    "id": "trashtalker:roast_lost_bot:2",
    "text": "No way! Forty lines of code just stole your lunch money!"
  },
  {
    "id": "trashtalker:roast_lost_bot:4",
    "text": "Beep boop — that's bot for \"hit the practice range and try again!\""
  },
  {
    "id": "trashtalker:roast_lost_bot:6",
    "text": "Delete the replay! We are NOT letting the robots frame this win on their wall!"
  },
  {
    "id": "trashtalker:roast_solo_fail:2",
    "text": "Clock hit zero! The timer doesn't even have hands and it still beat you!"
  },
  {
    "id": "trashtalker:roast_solo_fail:5",
    "text": "Stalled out before Z! Stretch those fingers and show that clock who's boss!"
  },
  {
    "id": "trashtalker:roast_sudden_death:2",
    "text": "BZZT! One tiny slip and your entire run evaporated! Brutal!"
  },
  {
    "id": "trashtalker:roast_sudden_death:4",
    "text": "Oh no, you tripped on THAT letter?! Shake it off and run it clean!"
  },
  {
    "id": "trashtalker:roast_sudden_death:6",
    "text": "Zero chill from Sudden Death! Slow down two percent and nail every key!"
  },
  {
    "id": "trashtalker:rank_down:2",
    "text": "Oof, demoted! Pack a tiny suitcase, we are winning those points right back!"
  },
  {
    "id": "trashtalker:rank_down:4",
    "text": "Slippery ladder today! Pretend that never happened and queue the revenge match!"
  },
  {
    "id": "trashtalker:rank_down:6",
    "text": "Down a rung — good news is the comeback arc is about to go crazy!"
  },
  {
    "id": "trashtalker:roast_tug_lose:2",
    "text": "Pulled right over the line! Dig your heels in and yank it back next match!"
  },
  {
    "id": "trashtalker:roast_tug_lose:4",
    "text": "Oof, out-pulled at the finish! Hit rematch and drag them right back!"
  },
  {
    "id": "trashtalker:roast_steal:2",
    "text": "Robbed in broad daylight! Run it back and steal every letter right back!"
  },
  {
    "id": "trashtalker:roast_steal:4",
    "text": "Wait, they took half your board?! Lock in and take revenge next round!"
  },
  {
    "id": "trashtalker:gremlin_win:2",
    "text": "Nooo! My precious pranks failed! Fine, take the Gremlin Slayer badge!"
  },
  {
    "id": "trashtalker:gremlin_win:4",
    "text": "Agh, foiled again! Enjoy your victory — tomorrow I bring nastier pranks!"
  },
  {
    "id": "trashtalker:gremlin_lose:2",
    "text": "Mwahahaha! Three pranks and you folded like a lawn chair!"
  },
  {
    "id": "trashtalker:gremlin_lose:4",
    "text": "Hah! Fell right into my traps! Retry if you dare!"
  },
  {
    "id": "trashtalker:friend_intro:1",
    "text": "I set that time half asleep. Let us see what you got."
  },
  {
    "id": "trashtalker:friend_intro:2",
    "text": "No excuses about cold fingers or lag this time."
  },
  {
    "id": "trashtalker:friend_intro:3",
    "text": "I left you a nice easy time to chase. Try not to trip."
  },
  {
    "id": "trashtalker:friend_intro:4",
    "text": "Twenty-six letters, one winner, and it is not looking good for you."
  },
  {
    "id": "trashtalker:friend_intro:5",
    "text": "My warm-up run is your final boss. Good luck."
  },
  {
    "id": "trashtalker:friend_intro:6",
    "text": "Try using all ten fingers this time, just a friendly tip."
  },
  {
    "id": "trashtalker:friend_intro:7",
    "text": "Do not blink or my ghost will lap you by letter M."
  },
  {
    "id": "trashtalker:friend_intro:8",
    "text": "Show me that legendary typing speed you keep bragging about."
  },
  {
    "id": "trashtalker:friend_intro:9",
    "text": "My ghost already ordered coffee at the finish line."
  },
  {
    "id": "trashtalker:friend_intro:10",
    "text": "Winner gets bragging rights all week. Do not fold now."
  },
  {
    "id": "trashtalker:friend_win:1",
    "text": "My ghost just waved at you from the finish line."
  },
  {
    "id": "trashtalker:friend_win:2",
    "text": "Nice try! Maybe switch from hunt-and-peck to actual typing."
  },
  {
    "id": "trashtalker:friend_win:3",
    "text": "My ghost barely broke a sweat on that one."
  },
  {
    "id": "trashtalker:friend_win:4",
    "text": "Too slow! Tell your thumbs I said hello."
  },
  {
    "id": "trashtalker:friend_win:5",
    "text": "Alphabet one, you zero. Run it back if you dare."
  },
  {
    "id": "trashtalker:friend_win:6",
    "text": "Close only counts in horseshoes, and that was not even close."
  },
  {
    "id": "trashtalker:friend_win:7",
    "text": "My ghost is still undefeated. Next challenger please!"
  },
  {
    "id": "trashtalker:friend_win:8",
    "text": "Bragging rights secured. Frame this scoreboard."
  },
  {
    "id": "trashtalker:friend_win:9",
    "text": "Almost had me... around letter B."
  },
  {
    "id": "trashtalker:friend_win:10",
    "text": "Rematch whenever your fingers recover from that."
  },
  {
    "id": "hypeman:taunt_start:1",
    "text": "Lock in right now! Twenty-six letters, zero mercy — let's fly!"
  },
  {
    "id": "hypeman:taunt_start:3",
    "text": "Lights up, hands down — time to melt this keyboard!"
  },
  {
    "id": "hypeman:taunt_start:5",
    "text": "All eyes on the board! Give me a highlight reel run right here!"
  },
  {
    "id": "hypeman:hype_win:1",
    "text": "BOOM! Packaged, shipped, and delivered a massive victory!"
  },
  {
    "id": "hypeman:hype_win:3",
    "text": "Unreal pace! Somebody check that keyboard, it is smoking!"
  },
  {
    "id": "hypeman:hype_win:5",
    "text": "Pure speed diff! Step up next challenger, nobody is safe!"
  },
  {
    "id": "hypeman:hype_win:7",
    "text": "Absolute clinic! Fast hands, cold nerves, huge win!"
  },
  {
    "id": "hypeman:hype_pb:2",
    "text": "NEW PB ALERT! Past you just got retired on the spot!"
  },
  {
    "id": "hypeman:hype_pb:5",
    "text": "WHOA! Somebody nerf those fingers, that new personal best is unreal!"
  },
  {
    "id": "hypeman:rank_up:1",
    "text": "Promoted to Silver! Let's go, the climb is officially on!"
  },
  {
    "id": "hypeman:rank_up:3",
    "text": "Promoted to Platinum! Okay, now we are seriously cooking!"
  },
  {
    "id": "hypeman:rank_up:5",
    "text": "Promoted to Master! The entire lobby is checking your name right now!"
  },
  {
    "id": "hypeman:rank_up:7",
    "text": "RANK UP! Straight up the ladder like an express elevator!"
  },
  {
    "id": "hypeman:hype_streak:1",
    "text": "Streak is alive! Don't you dare let that flame go out!"
  },
  {
    "id": "hypeman:hype_streak:3",
    "text": "Pure consistency! Showing up every day and torching the board!"
  },
  {
    "id": "hypeman:hype_streak:5",
    "text": "Locked in day after day! That streak badge is shining bright!"
  },
  {
    "id": "hypeman:hype_rank1:1",
    "text": "NUMBER ONE ON THE BOARD! Nobody can touch that time today!"
  },
  {
    "id": "hypeman:hype_rank1:3",
    "text": "TOP OF THE LEADERBOARD! Absolute perfection from start to finish!"
  },
  {
    "id": "hypeman:hype_rank1:5",
    "text": "King of the hill! That number one time is going to stand tall!"
  },
  {
    "id": "hypeman:hype_top5:1",
    "text": "TOP FIVE! You are officially running with the fastest hands in the game!"
  },
  {
    "id": "hypeman:hype_top5:3",
    "text": "Broke into the Top Five! Big-time speed on a stacked board!"
  },
  {
    "id": "hypeman:hype_top5:5",
    "text": "Massive run — straight into the Top Five! Keep that heat coming!"
  },
  {
    "id": "hypeman:hype_tug_win:1",
    "text": "You dragged that rope straight across the line! Total Tug of War domination!"
  },
  {
    "id": "hypeman:hype_tug_win:3",
    "text": "Unstoppable momentum! They never stood a chance in Tug of War!"
  },
  {
    "id": "hypeman:hype_steal:1",
    "text": "STOLEN! You snatched their letters right out from under their fingers!"
  },
  {
    "id": "hypeman:hype_steal:3",
    "text": "You raided their sequence and ran away with the win! Cold-blooded!"
  },
  {
    "id": "hypeman:friend_respect:1",
    "text": "Okay, okay, fair play! You actually smoked my ghost."
  },
  {
    "id": "hypeman:friend_respect:2",
    "text": "Wait a second, how did you beat that? Respect!"
  },
  {
    "id": "hypeman:friend_respect:3",
    "text": "My ghost just got humbled. Nicely done!"
  },
  {
    "id": "hypeman:friend_respect:4",
    "text": "Not gonna lie, that was impressive. You got me."
  },
  {
    "id": "hypeman:friend_respect:5",
    "text": "Okay speed demon, you actually backed up the hype."
  },
  {
    "id": "hypequeen:taunt_start:2",
    "text": "Fingers ready? Show this arena what pure typing speed looks like!"
  },
  {
    "id": "hypequeen:taunt_start:4",
    "text": "Let's go! Clean rhythm, fast hands, and straight to the top!"
  },
  {
    "id": "hypequeen:taunt_start:6",
    "text": "Deep breath, sharp focus — go own every single letter!"
  },
  {
    "id": "hypequeen:hype_win:2",
    "text": "Clean sweep! Your fingers just made that look effortless!"
  },
  {
    "id": "hypequeen:hype_win:4",
    "text": "YES! Flawless rhythm from A to Z — total domination!"
  },
  {
    "id": "hypequeen:hype_win:6",
    "text": "That was electric! You left them in the dust before letter M!"
  },
  {
    "id": "hypequeen:hype_win:8",
    "text": "Locked in and unstoppable! That win belongs in the highlight reel!"
  },
  {
    "id": "hypequeen:hype_pb:3",
    "text": "Personal best smashed! You are leveling up right before our eyes!"
  },
  {
    "id": "hypequeen:hype_pb:6",
    "text": "Certified speed demon! That PB is going straight to the top of your Career!"
  },
  {
    "id": "hypequeen:rank_up:2",
    "text": "Promoted to Gold! Shiny new badge and serious big-league speed!"
  },
  {
    "id": "hypequeen:rank_up:4",
    "text": "Promoted to Diamond! Ice-cold fingers and pure elite accuracy!"
  },
  {
    "id": "hypequeen:rank_up:6",
    "text": "GRANDMASTER! Bow down — we have an absolute typing legend in the arena!"
  },
  {
    "id": "hypequeen:rank_up:8",
    "text": "Promotion locked in! Keep stacking wins — nobody can slow you down!"
  },
  {
    "id": "hypequeen:hype_streak:2",
    "text": "Another day, another win! That daily streak is looking unstoppable!"
  },
  {
    "id": "hypequeen:hype_streak:4",
    "text": "On fire! Keep that streak climbing — nobody matches your rhythm!"
  },
  {
    "id": "hypequeen:hype_streak:6",
    "text": "Unbroken momentum! Come back tomorrow and keep the fire rolling!"
  },
  {
    "id": "hypequeen:hype_rank1:2",
    "text": "Rank one secured! Take the crown — everyone else is chasing your ghost!"
  },
  {
    "id": "hypequeen:hype_rank1:4",
    "text": "First place! You just set the benchmark for the whole arena!"
  },
  {
    "id": "hypequeen:hype_rank1:6",
    "text": "Gold medal speed! Straight to the number one spot without blinking!"
  },
  {
    "id": "hypequeen:hype_top5:2",
    "text": "Top five finish! Elite pace — one more push and number one is in reach!"
  },
  {
    "id": "hypequeen:hype_top5:4",
    "text": "Top five locked in! Your name belongs right up there with the heavy hitters!"
  },
  {
    "id": "hypequeen:hype_top5:6",
    "text": "So fast! Top five today, and the podium is calling your name!"
  },
  {
    "id": "hypequeen:hype_tug_win:2",
    "text": "Pure pulling power! Every letter yanked them closer to defeat!"
  },
  {
    "id": "hypequeen:hype_tug_win:4",
    "text": "Rope claimed, match won! Flawless pressure from start to finish!"
  },
  {
    "id": "hypequeen:hype_steal:2",
    "text": "Grand theft alphabet! Cleanest steal on the board today!"
  },
  {
    "id": "hypequeen:hype_steal:4",
    "text": "Every key stolen, every point yours — highway robbery at top speed!"
  },
  {
    "id": "hypequeen:friend_respect:1",
    "text": "Whoa, alright! I take back the trash talk, that was clean."
  },
  {
    "id": "hypequeen:friend_respect:2",
    "text": "Alright, you earned the crown on that run. Hats off."
  },
  {
    "id": "hypequeen:friend_respect:3",
    "text": "Sheesh, lightning hands! I am coming for a rematch."
  },
  {
    "id": "hypequeen:friend_respect:4",
    "text": "Well played! I owe you a rematch after that heater."
  },
  {
    "id": "hypequeen:friend_respect:5",
    "text": "GG! Pure speed, zero mercy. Take your bow."
  },
  {
    "id": "coach:cup_ceremony_close:2",
    "text": "Tough finish at the wire, champ. You went deep into the bracket — rest those hands and take the crown tomorrow."
  },
  {
    "id": "coach:roast_close_loss:1",
    "text": "Off by a heartbeat. You had the pace — tighten one keystroke and that win is yours."
  },
  {
    "id": "coach:roast_close_loss:3",
    "text": "That close means you're right there. Keep your rhythm steady and run it back."
  },
  {
    "id": "coach:roast_close_loss:5",
    "text": "One tiny stumble at the wire — shake out your hands, the next run is yours."
  },
  {
    "id": "coach:roast_solo_fail:3",
    "text": "Out of time on that one. Breathe, keep your eyes one letter ahead, and go again."
  },
  {
    "id": "coach:roast_solo_fail:6",
    "text": "Clock caught you at the end. You know the pattern now — give it one more clean shot."
  },
  {
    "id": "coach:rank_down:1",
    "text": "Slipped down a tier. Happens to every competitor — reset and climb right back."
  },
  {
    "id": "coach:rank_down:3",
    "text": "Temporary drop, nothing more. Focus on clean accuracy and the rating returns."
  },
  {
    "id": "coach:rank_down:5",
    "text": "Every great comeback starts with a tough loss. Take a breath and go again."
  },
  {
    "id": "cohost:explain_solo_first_half_sprint:1",
    "text": "First Half Blitz. Sprint A to M only, 13 fast letters of pure opening speed."
  },
  {
    "id": "announcer:explain_solo_second_half_sprint:1",
    "text": "Finish Line Sprint. Start at N and dash straight to Z, 13 letters to the finish line."
  },
  {
    "id": "cohost:explain_solo_consonant_cruise:1",
    "text": "No Vowels. Skip A E I O U, and race through all 21 consonants."
  },
  {
    "id": "announcer:explain_solo_double_run:1",
    "text": "Double Sprint. Type A to Z twice in a row, 52 letters, for pure rhythm and flow."
  },
  {
    "id": "cohost:explain_solo_half_reverse:1",
    "text": "Boomerang Half. Type A to M forward, then flip around and race Z down to N."
  },
  {
    "id": "cohost:explain_duel_half_blitz:1",
    "text": "Half Blitz A to M. Best of 3 turbo sprint, first half A to M only, 13 letters per round."
  },
  {
    "id": "announcer:explain_duel_every_other:1",
    "text": "Every Other 1v1. One-round showdown: skip every second letter, A C E G to Y."
  },
  {
    "id": "cohost:explain_duel_double_vowels:1",
    "text": "Double Vowels 1v1. One-round showdown: type A to Z and hit every vowel A E I O U twice."
  },
  {
    "id": "cohost:explain_twist_first_half:1",
    "text": "First Half Blitz Twist. Type A to M only, 13 fast letters to outpace today's Boss."
  },
  {
    "id": "announcer:explain_twist_skip_two:1",
    "text": "Skip Two Twist. Every third letter only, A D G J M P S V Y, nine sharp hits against the Boss."
  },
  {
    "id": "cohost:explain_twist_alphabet_sandwich:1",
    "text": "Alphabet Sandwich Twist. Alternate outside-in from A and Z to M and N against today's Boss."
  },
  {
    "id": "cohost:explain_custom_first_half:1",
    "text": "Custom Challenge A to M Blitz. Sprint the first 13 letters from A to M."
  },
  {
    "id": "announcer:explain_custom_double_vowels:1",
    "text": "Custom Challenge Double Vowels. Type A to Z and hit every vowel A E I O U twice."
  }
];
