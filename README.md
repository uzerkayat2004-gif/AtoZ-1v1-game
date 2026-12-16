<div align="center">

<img src="public/og-card.png" alt="AtoZ 1v1 — Type A to Z faster than your rival" width="760" />

# AtoZ 1v1 — Competitive Alphabet Speed-Racing Game

**Everyone knows `A → Z` — until a timer starts, a live rival races beside you, or today's Boss flips the rules.**

A free, fast-paced browser & installable mobile web game for **desktop physical keyboards** and **phone/tablet touchscreens** — **zero downloads, zero signup required.**

[![Play Live](https://img.shields.io/badge/Play%20Live-atoz--1v1.pages.dev-6366f1?style=for-the-badge&logo=googlechrome&logoColor=white)](https://atoz-1v1.pages.dev)
[![Jump into Arena](https://img.shields.io/badge/Arena-%2Fplay-ea580c?style=for-the-badge&logo=speedtest&logoColor=white)](https://atoz-1v1.pages.dev/play)
[![PWA Ready](https://img.shields.io/badge/Phone%20%26%20Desktop-PWA%20Ready-10b981?style=for-the-badge)](https://atoz-1v1.pages.dev/play)
[![License: BSD-3-Clause](https://img.shields.io/badge/License-BSD--3--Clause-0f172a?style=for-the-badge)](LICENSE)

[**Play Now**](https://atoz-1v1.pages.dev) · [**Launch Arena**](https://atoz-1v1.pages.dev/play) · [**Player Guide**](public/help.txt) · [**Audio Credits**](CREDITS.md)

</div>

---

## What Is AtoZ 1v1?

**AtoZ 1v1** turns the 26 letters everyone learned as a kid into a split-second competitive speedrun and live head-to-head duel:

1. Enter an arena and press **`Start`** (or **`Enter` / `Space`** on desktop).
2. Wait through the frame-accurate **`3 → 2 → 1 → GO!`** audio-visual countdown.
3. Type or tap the target sequence (usually **`A → Z`**) as fast and cleanly as possible before the clock runs out.
4. Track every millisecond against live 1v1 opponents, your own **Personal Best Ghost**, daily **Bosses**, **The Gremlin**, and global **World / Continent / Country** leaderboards.

Wrong keys apply a brief **250ms stun freeze** (or **+0.5s** time penalty with no freeze in *Typo Tax*), keeping speed and accuracy equally rewarding for casual players and speedrunners alike.

---

## Live Screenshots

### Interactive Landing Page (`https://atoz-1v1.pages.dev`)
*Try racing **Rookie Bot**, **Pro Bot**, or **Titan Bot** straight from the homepage interactive keyboard before entering the full arena.*

<p align="center">
  <img src="docs/images/website-landing.png" alt="AtoZ 1v1 interactive website landing page with live warmup keyboard" width="840" />
</p>

### Today Hub — Dark & Light Themes (`https://atoz-1v1.pages.dev/play`)
*Daily resetting leaderboards (`00:00 UTC`), Yesterday's Champions podium, and the 4-mode Daily Grand Slam tracker.*

| Dark Theme | Light Theme |
| :---: | :---: |
| <img src="docs/images/today-hub.png" alt="AtoZ 1v1 Today Hub in Dark Mode" width="460" /> | <img src="docs/images/today-hub-light.png" alt="AtoZ 1v1 Today Hub in Light Mode" width="460" /> |

### Live Race Arena & Result Cards
*Live millisecond stopwatch, progress bar vs. rivals & PBs, tactile 3D mechanical keyboard, slowest-key breakdown, and shareable Result Cards.*

| Active Sprint Arena | Split-Second Result Summary |
| :---: | :---: |
| <img src="docs/images/race-arena.png" alt="AtoZ 1v1 active sprint race in Dark Mode" width="460" /> | <img src="docs/images/result-screen.png" alt="AtoZ 1v1 race result screen with Slowest Keys analysis" width="460" /> |

### Modes Hub, Custom Keyboard Studio, Daily Cup & Career Heatmap

| All Game Modes Hub | 3D Keyboard Skins Studio |
| :---: | :---: |
| <img src="docs/images/game-modes.png" alt="AtoZ 1v1 Game Modes selector" width="460" /> | <img src="docs/images/skins-studio.png" alt="AtoZ 1v1 Skins and Hardware Variants keyboard customizer" width="460" /> |
| **24-Hour Async Daily Cup** | **Career & Per-Letter Speed Heatmap** |
| <img src="docs/images/daily-cup.png" alt="AtoZ 1v1 24-hour Daily Cup async tournament" width="460" /> | <img src="docs/images/career-heatmap.png" alt="AtoZ 1v1 Career stats, Trophy Cabinet, and Letter Speed Heatmap" width="460" /> |

### Mobile Touch & Installable Web App (`390×844`)
*Responsive on-screen touch QWERTY keyboard, single-row bottom navigation, and automatic background PWA updates when added to a phone Home Screen.*

<p align="center">
  <img src="docs/images/mobile-today.png" alt="AtoZ 1v1 Mobile Today Hub" width="260" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/images/mobile-arena.png" alt="AtoZ 1v1 Mobile Touch Keyboard Arena" width="260" />
</p>

---

## Game Modes

All daily challenges, leaderboards, and the Daily Cup rotate automatically at **`00:00 UTC`** with a strict **7-day no-repeat window** and zero cross-mode rule collisions. Your first finish locks today's official daily rank; unlimited replays let you practice and push your Personal Best.

| Mode | Format | How It Plays |
| :--- | :--- | :--- |
| **Daily Solo** | 16 accessible rules | Fresh daily solo challenge: `Classic Sprint`, `Beat the Clock`, `Countdown Sprint` (10s blitz), `First Half Blitz` (`A–M`), `Finish Line Sprint` (`N–Z`), `Every Other`, `Skip Two`, `No Vowels`, `Double Vowels`, `Speed Ladder`, `Double Sprint`, `Reverse` (`Z–A`), `Boomerang Half`, `Random Letters`, `Alphabet Sandwich`, and `Typo Tax` (`+0.5s`/typo). |
| **Daily 1v1 & Quick Match** | 10 rotating formats | Real-time WebSocket matchmaking (`Tug of War`, `Handicap Duel`, `First to 3`, `Steal`, `Pressure`, `Half Blitz A–M`, `Random Letters`, `Relay 52`, `Every Other 1v1`, `Double Vowels 1v1`). A clearly labeled Smart Bot fills in after ~10s if nobody is waiting. |
| **Ranked 1v1** | Best of 3 (`A → Z`) | Start at **1000 Elo**; finish 5 placements to unlock **Bronze → Silver → Gold → Platinum → Diamond → Master → Grandmaster** rankings across **World**, **Continent**, and **Country** boards. |
| **Invite a Friend** | Bo3 or Bo5 live room | Generate a 5-character room code or direct link, pick a pre-match taunt, Ready Check together, and battle live head-to-head. |
| **Custom Challenges** | Ghost or Live host | Create up to **3 challenges/day** across `A–Z`, `A–M Blitz`, `Z–A`, `Skip`, `Vowel-Free`, `Double Vowels`, or `Mirror`, with optional custom letters/timers. Record your base ghost run until satisfied, then dare anyone with one link. |
| **Daily Twist** | 10 Boss Battles | Outpace today's daily **Boss Ghost** (`First Half Blitz`, `Reverse`, `Skip`, `Skip Two`, `Vowel-Free`, `Double Vowels`, `Shuffled Sprint`, `Half Reverse`, `Sandwich`, `Mirror`) to earn Boss Badges. |
| **Daily Troll ("The Gremlin")** | 6 chaos variants + 16 pranks | Survive playful seeded pranks (`Fake GO!`, `Rewind -2`, `Ice Freeze`, `Key Swap`, `Decoy Glow`, `Fake Finish`) across 4 keyboard/tap modes + 2 on-screen layout boards (`ABCD Board`, `Row Flip Board`) to unlock **Gremlin Slayer**. |
| **Daily Cup** | 24-hour async bracket | Unlimited players via auto-expanding GSL Group Stage → Single-Elimination Playoffs → Best-of-5 Grand Final. Play matches asynchronously on your own schedule inside each round window. |

---

## Standout Features

- **7-Actor Voice Cast & Dynamic Audio (`ElevenLabs` + Web Audio):** `270` normalized (`-16 LUFS`) voice clips across 7 distinct male & female characters (`Announcer`, `Co-Host`, `Roaster`, `Trash-Talker`, `Hype Man`, `Hype Queen`, `Coach`), `10` rotating countdown voices, `14` tactile SFX, `3` result fanfares, `6` ducked background music tracks, live captions, and a voiced **Audio Overview** inside *How to Play*.
- **3D Keyboard Studio (`Skins` Tab):** Mix and match **12 colorway themes** (`Daylight Classic` & `Obsidian Forge` free at start + 10 earnable), **3 keycap profiles** (`Sculpted`, `Artisan Cut`, `Mochi Bubble`), **3 finishes** (`Satin PBT`, `Frosted Poly`, `Piano Gloss`), and **3 lighting modes** (`Tactile Focus`, `Chassis Halo`, `Reactive Pulse`).
- **Streaks, Grand Slams & Freezes:** Finish all 4 daily pillars (`Solo`, `1v1`, `Twist`, `Troll`) on the same UTC day for a **Daily Grand Slam** + Streak Freeze (automatic protection if you miss a day).
- **Career Analytics & Cross-Device Sync:** Per-letter **Speed Heatmap**, 14-day **Elo History Chart**, **Trophy Cabinet**, shareable PNG **Result Cards**, and **Settings Sync Codes** to transfer profiles seamlessly without creating accounts or passwords.
- **Bot Dojo:** Warm up against 7 progressive tiers (`Rook_BRZ` through `Apex_GM`) with an optional Practice Key Guide.
- **Anti-Cheat Integrity:** Every official finish submits a monotonic millisecond `keyLog` tied to a server-issued race receipt, enforcing minimum key intervals (`25ms`), realistic speed floors (`1.5s` / 26 letters), wrong-key stun timing (`250ms`), and server-side `clickOnly` checks.

---

## Architecture & Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend & PWA** | React 19, TypeScript 6, Tailwind CSS v4, Framer Motion, Vite 8 | Landing page, responsive desktop/mobile Arena, 3D Keyboard Studio, Web Audio scheduler, and auto-updating PWA (`sw.js`) |
| **Edge Web Hosting** | Cloudflare Pages (`atoz-1v1.pages.dev`) | Static CDN hosting with strict CSP headers (`public/_headers`) and privacy-friendly Web Analytics |
| **Real-Time Backend** | Cloudflare Workers (`atoz-1v1`) + **Durable Objects** | WebSocket coordination across `MatchmakerDO`, `RoomDO`, `MatchDO`, and `CupDO` for live 1v1 duels & Daily Cups |
| **Database & Receipts** | Cloudflare **D1** (`atoz-web-db`) | Device-bound sessions, server-anchored race receipts, global daily boards, Elo standings, Custom Challenges, and Sync Codes |
| **Audio Pipeline** | ElevenLabs TTS / Sound / Music APIs + `ffmpeg` | Build-time audio generation and `-16 / -21 LUFS` loudness normalization (the live client never calls external AI APIs) |
| **Quality & Testing** | Vitest (`58` suites, `303` tests), ESLint 10, `tsc --build` | Rules engine, anti-cheat validation, 365-day rotation checks, multiplayer heartbeats, and audio manifest parity |

---

## Project Structure

```text
atoz-web/
├── public/                 # PWA manifest, service worker, headers, legal pages, help.txt, audio/
├── src/
│   ├── client/
│   │   ├── components/     # Keyboard Studio, Cup bracket, Custom Challenges, How to Play, Modals
│   │   ├── engine/         # apiClient, localStore, soundEngine, remoteMultiplayer, webBridge
│   │   └── views/          # WebsiteLandingView, HomeView, ArenaView, ResultView
│   └── shared/             # Canonical rule registry, sequence generators, calendar, anti-cheat validation, Elo, Troll & Twist logic
├── server/
│   ├── src/                # Cloudflare Worker router, Durable Objects (Match/Room/Matchmaker/Cup), D1 store
│   ├── migrations/         # D1 SQL schema migrations
│   └── wrangler.toml       # Worker & Durable Object bindings
├── scripts/                # Build-time audio generation & clip verification scripts
└── tests/                  # 58 Vitest unit & integration test suites
```

---

## Local Development & Verification

### Prerequisites
- **Node.js `>= 24.0.0`**
- **npm**
- **Cloudflare Wrangler CLI** (included inside `server/node_modules`) for backend dev/deploy

### Setup & Run Locally

```bash
# 1. Install frontend & server dependencies
npm install
npm --prefix server install

# 2. Start local Vite frontend dev server (client-only / offline-capable)
npm run dev

# 3. (Optional) Run local Cloudflare Worker + Durable Objects + D1 in another terminal
cd server
.\node_modules\.bin\wrangler.cmd dev
```

### Verification Suite

```bash
npm run verify:clips      # Verify every canonical rule has a valid, normalized voice clip
npm run test:types        # Frontend & shared TypeScript check
npm run lint              # ESLint across src/
npm run test:unit         # All 58 Vitest suites (303 tests)
npm run build             # Production bundle in dist/
```

Server typecheck (Windows / cross-platform):

```bash
npm --prefix server exec tsc -- --noEmit
```

---

## Credits, Legal & Contact

- **Created by:** [Uzair Kayat](https://github.com/uzerkayat2004-gif)
- **Live Game:** [https://atoz-1v1.pages.dev](https://atoz-1v1.pages.dev) · [Play Directly](https://atoz-1v1.pages.dev/play)
- **Audio & Music Provenance:** [CREDITS.md](CREDITS.md) · [assets/music/LICENSES.md](assets/music/LICENSES.md)
- **Legal & Support:** [Privacy Policy](public/privacy.html) · [Terms of Service](public/terms.html) · `kayatuzair525@gmail.com`
- **License:** [BSD-3-Clause](LICENSE)
