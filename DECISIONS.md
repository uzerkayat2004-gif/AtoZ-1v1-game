# Implementation Decisions (`DECISIONS.md`)

Where the specification left implementation details open, the simplest solution matching Devvit Web 0.15 constraints and the spirit of the AtoZ 1v1 spec was chosen and documented here:

1. **Realtime Channel Naming (`_` instead of `-`):**
   `@devvit/realtime@0.15.6` enforces `/[^a-zA-Z0-9_]/` on channel identifiers at runtime (hyphens `-` and colons `:` both throw `invalid channel name`). IDs and channel builders (`getUserRealtimeChannel`, `getMatchRealtimeChannel` in `src/shared/config.ts`) normalize to `[a-zA-Z0-9_]` (`user_<id>` and `match_<id>`), and `createRandomId` uses `_` separators.

2. **Serverless Match Progression (Timestamp-Driven + Atomic Redis Transactions):**
   Because Devvit Web Hono handlers execute per HTTP request without guaranteed long-lived background timers between requests, round transitions, Smart Bot completions, 10s round inactivity losses, 20s match forfeits, and `limit + 5s` cutoff closures are evaluated deterministically from timestamps inside `mutateMatchAtomic` (`redis.watch` / `multi` / `exec`) on every `/api/match/{state,progress,heartbeat,finish,forfeit}` call, guarded by a single-shot `rewardsApplied` flag so Elo/boards/streaks apply at most once.

3. **Sorted-Set Tie Breaking ("Tie Goes to Earlier Submission"):**
   Redis ZSETs break identical scores lexicographically by member ID. `buildTieBreakScore` adds a tiny monotonic sub-millisecond fraction `clamp((nowMs - epochOrigin) / scale, 1e-6, 0.99)` to positive integer scores (`ms` or `1e9 + sumMs`) while storing exact values in `solo:done` / `duel:done` and recovering exact integer display scores via `Math.floor(score)`.

4. **Multi-Alphabet Display (`Double A to Z` 52 & `Triple Run` 78):**
   To preserve clean fit on `360x640` mobile viewports without shrinking keycaps below comfortable touch size, `KeyRibbon` and `MechanicalKeyboard3D` display the active 26-letter alphabet slice (`pageStart = Math.floor(cursor / 26) * 26`) with a continuous `Run 1/3`..`3/3` (or `1/2`..`2/2`) pill indicator and unbroken race clock.

5. **Mobile Touch Responsiveness & Native Keyboard Prevention:**
   During active races, zero `<input>` or focusable text fields are mounted (`tabIndex={-1}` on key buttons), preventing mobile OS keyboards from opening. On-screen keys handle `onPointerDown` (`e.preventDefault()`) for zero-latency touch response, while `KeyRibbon` defaults to the compact grid layout below `680px` width and lazy-loads `MechanicalKeyboard3D` via `React.lazy`.

6. **Keystroke Timing & Mistake Stun Rounding Tolerance:**
   `processTypingKey` computes monotonic integer elapsed ms (`Math.round`), while `validateKeyLog` allows a 2ms IEEE-754 rounding cushion (`MISTAKE_STUN_MS - 2 = 248ms` and `FALSE_START_STUN_MS - 2 = 298ms`) so legitimate rapid hits right as a stun unlocks are never false-rejected.

7. **Scaled Anti-Cheat Pace Floor for 52/78-Letter Modes:**
   For `length = 26`, times `< 1500ms` are rejected and `< 2600ms` are flagged `unverified`. For 52/78 letters, both thresholds scale proportionally `(length / 26) * threshold` (`3000ms`/`4500ms` hard reject; `5200ms`/`7800ms` unverified flag).

8. **Bot Preset Names Without Region Codes:**
   Per Hard Rule 5 (no country/region references anywhere), `countryCode` fields were omitted from `BotPreset` and legacy `_IN`/`_US`/`_JP`/`_KR` handles were updated to tier-themed handles (`Vanguard_GLD`, `Volt_PLT`, `Kaze_DMD`, `Viper_MST`).

9. **Friend Duel Share Sheet Prefill:**
   Because Devvit Web provides `showShareSheet({ data })` and `getShareData()`, Friend Duel both supports manual 5-character unambiguous code entry (`ABCDEFGHJKMNPQRSTUVWXYZ23456789`) and passes the room code in `showShareSheet` data to prefill Join mode automatically when opened from a share link.

10. **Flair Preservation & Idempotent Daily Rollover:**
    User flair is tracked via `flair:appSet:<userId>` in Redis and compared against `user.getUserFlairBySubreddit(subredditName)` before any write; custom user-set flairs are never overwritten. `/internal/daily-post` inspects request payload (`TaskRequest` vs `MenuItemRequest`) so both the `0 0 * * *` cron task and the moderator menu action share the exact same idempotent post creation + champion flair cleanup handler.

11. **Percentile & Cross-Platform Test Tooling:**
    `computePercentileFaster(rankOneBased, totalPlayers)` computes `round(((totalPlayers - rankOneBased) / totalPlayers) * 100)` (`100` when `totalPlayers <= 1`). Framework-free game logic stays in `src/shared/` while Vitest suites live in `tests/*.test.ts`, and `package.json`'s `lint` script uses `eslint src` so CI and local Windows/Linux terminals run identically.
