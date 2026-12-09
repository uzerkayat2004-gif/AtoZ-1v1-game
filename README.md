# AtoZ 1v1

AtoZ 1v1 is a competitive alphabet speed-racing web game for desktop keyboards and mobile touchscreens.  
Race `A → Z` across daily rules, live head-to-head Best-of-N duels, Boss Twists, Gremlin pranks, 24-hour Daily Cups, Quick Match Elo matchmaking, and shareable Beat-the-Host custom challenges.

---

## Live Architecture

- **Live URL (Frontend + API + WebSockets):** `https://atoz-1v1.streamlaughs.workers.dev` (Cloudflare Workers Static Assets + Durable Objects + D1 — ready for any custom domain later).
- **Backend (`server/`):** Dedicated **Cloudflare Worker** (`atoz-1v1`) with:
  - **SQLite Durable Objects** (`MatchmakerDO`, `RoomDO`, `MatchDO`) for real-time 1v1 WebSocket duels, matchmaking, and Friend rooms.
  - **Cloudflare D1** (`atoz-web-db`) for global Daily leaderboards, World/Continent/Country Elo rankings, Records, profile sync, and cross-device shareable Custom Challenges.
- **Audio & Voices:** 7-actor male & female voice cast (`270` lines), `14` SFX, `3` result stings, and `2` featured music loops powered by **ElevenLabs** (commercial license) + 4 additional CC0 1.0 background tracks.

---

## Local Development & Verification

```bash
npm install
npm --prefix server install

npm run verify:clips
npm run test:types
npm run lint
TZ=UTC npm run test:unit
npx --prefix server tsc -p server/tsconfig.json --noEmit
VITE_MULTIPLAYER_URL=wss://atoz-1v1.streamlaughs.workers.dev npm run build
npx --prefix server wrangler deploy
```

---

## Credits & Legal

- **License:** `BSD-3-Clause` — see [LICENSE](LICENSE).
- **Legal pages:** [Privacy Policy](public/privacy.html) and [Terms of Service](public/terms.html).
- **Audio:** [CREDITS.md](CREDITS.md) and [assets/music/LICENSES.md](assets/music/LICENSES.md).
