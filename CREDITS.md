# Audio Credits & Asset Provenance

All voice acting, sound effects, result stings, and featured music loops in `public/audio/` are licensed for AtoZ 1v1 (zero third-party ripped audio or unlicensed samples).

## ElevenLabs License & Attribution (Starter Plan)

- **Generated with ElevenLabs:** All 270 character voice lines (`eleven_multilingual_v2`), all 14 sound effects and 3 result stings (`eleven_text_to_sound_v2`), and the 2 featured background music loops (`chill-lofi.mp3`, `battle-mode.mp3` via `music_v1`) were generated under an active **ElevenLabs Starter** subscription.
- **Commercial Rights:** ElevenLabs paid plans (Starter and above) include commercial usage rights for generated audio (perpetual for audio created while subscribed, subject to ElevenLabs' Terms of Service for standard indie/web distribution). Explicit attribution is not legally mandatory on Starter, and is included here and in-game for transparency.
- **Runtime Isolation:** All ElevenLabs calls run strictly at build time (`scripts/generate-elevenlabs-audio.mjs`). The shipped game only plays static pre-rendered MP3 files under `public/audio/` and never calls the ElevenLabs API.

## Background Music Tracks (`public/audio/music/`)

All 6 looping tracks are loudness-normalized to `-21 LUFS` (`ffmpeg loudnorm`) so voice lines (`-16 LUFS`) remain clearly intelligible above background music:

| Track ID | Display Name | File | Mood | Tempo / Length | Source | License |
| --- | --- | --- | --- | --- | --- | --- |
| `chill-lofi` | Chill Lo-fi | `public/audio/music/chill-lofi.mp3` | Warm · Mellow | 78 BPM · 30s | ElevenLabs Music (`music_v1`) | ElevenLabs Commercial (Starter) |
| `battle-mode` | Battle Mode | `public/audio/music/battle-mode.mp3` | High Energy · Intense | 142 BPM · 30s | ElevenLabs Music (`music_v1`) | ElevenLabs Commercial (Starter) |
| `synthwave-drive` | Synthwave Drive | `public/audio/music/synthwave-drive.mp3` | Neon · Driving | 112 BPM · 68.57s | Original procedural synth (`generate_v36_music.py`) | CC0 1.0 Universal |
| `arcade-chiptune` | Arcade Chiptune | `public/audio/music/arcade-chiptune.mp3` | 8-Bit · Upbeat | 132 BPM · 65.45s | Original procedural synth (`generate_v36_music.py`) | CC0 1.0 Universal |
| `focus-ambient` | Focus Ambient | `public/audio/music/focus-ambient.mp3` | Calm · Minimal | 72 BPM · 66.67s | Original procedural synth (`generate_v36_music.py`) | CC0 1.0 Universal |
| `lobby` | Classic Lounge | `public/audio/music/lobby.mp3` | Sleek · Original | 100 BPM · 62.40s | Original procedural synth (`generate_v36_music.py`) | CC0 1.0 Universal |

See [assets/music/LICENSES.md](assets/music/LICENSES.md) for full music license notes.

## Result Stings (`public/audio/music/`)

Generated via ElevenLabs Sound Generation (`eleven_text_to_sound_v2`) and normalized to `-18 LUFS`:
- `win.mp3` — upbeat arcade esports victory sting
- `lose.mp3` — playful descending defeat sting
- `pb.mp3` — sparkling new personal best fanfare

## Sound Effects (`public/audio/sfx/`)

Generated via ElevenLabs Sound Generation (`eleven_text_to_sound_v2`) and normalized (`-21 LUFS` for gentle key taps, `-17 LUFS` to `-18 LUFS` for UI/match cues, silence-trimmed):
- `key_correct_1.mp3`, `key_correct_2.mp3`, `key_correct_3.mp3` — soft creamy mechanical keycap click variations
- `key_wrong.mp3` — muted wrong-letter thud / buzzer feedback
- `combo_tick.mp3` — sparkling ascending combo milestone chime
- `countdown.mp3` & `countdown_go.mp3` — crisp countdown ping & race start GO chime
- `tick_last5.mp3` — urgent final 5-second warning tick
- `finish.mp3` — race completion flourish
- `elo_up.mp3` & `elo_down.mp3` — rating delta cues
- `rank_up.mp3` & `rank_down.mp3` — tier promotion fanfare & demotion chord
- `crowd_cheer.mp3` — esports arena crowd cheer for Daily Cup ceremonies

## Voice Cast (`public/audio/voice/cast/`, 7 Actors — 4 Male, 3 Female)

Generated via ElevenLabs TTS (`eleven_multilingual_v2`, `mp3_44100_128`), normalized to `-16 LUFS`, and packed with `180ms` gaps into 7 character sprite MP3s indexed in `public/audio/voice/manifest.json` (`270` lines covering all `46` rules, all `8` feature explainers, all `50` Friend Trash Talk lines, countdowns, round/match calls, Daily Troll pranks, Boss lines, Cup ceremonies, and mixed male/female roasts & hype):

| Character | Gender | ElevenLabs Voice | Role | Lines |
| --- | --- | --- | --- | --- |
| **Announcer** (`announcer`) | Male | Adam - Dominant, Firm | Main Announcer — rules, countdowns, rounds, Cup, mouse-only warning | 55 |
| **Co-Host** (`cohost`) | Female | Alice - Clear, Engaging Educator | Co-Host — mode intros, rules, Cup results, PBs, close losses, Boss | 39 |
| **Roaster** (`roaster`) | Male | Callum - Husky Trickster | Roaster & Gremlin — bot/player roasts, Daily Troll pranks, friend taunts | 61 |
| **Trash-Talker** (`trashtalker`) | Female | Laura - Enthusiast, Quirky Attitude | Trash-Talker — 1v1 roasts, timeouts, rank drops, friend taunts | 44 |
| **Hype Man** (`hypeman`) | Male | Charlie - Deep, Confident, Energetic | Hype Man — wins, streaks, Top 5, #1, promotions | 31 |
| **Hype Queen** (`hypequeen`) | Female | Jessica - Playful, Bright, Warm | Hype Queen — wins, streaks, PBs, promotions | 31 |
| **Coach** (`coach`) | Male | Bill - Wise, Mature, Balanced | Coach — near misses, comeback encouragement, Cup consolation | 9 |
