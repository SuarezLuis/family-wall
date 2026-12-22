# CLAUDE.md

Family Wall: personal Umbrel app for a kitchen wall screen. Owner: SuarezLuis. Setup and release steps are in `README.md`.

- `server/src/index.ts` is the whole HTTP API. `ical.ts` expands one .ics feed (recurrences, moved and cancelled instances, undefined zones fall back to the family timezone); `calendar.ts` fetches every 5 minutes and builds the week and countdowns; `kitchen.ts` is groceries (each with an optional store) and meals (a table each for lunch and dinner); `family.ts` is the family calendar kept here (events, edits, repeats written as RRULE and expanded through `ical.ts`, reminder timing per occurrence, the .ics feed); `backup.ts` exports and restores everything; `notify.ts` sends reminders to Telegram and ntfy once a minute; `weather.ts` is Open-Meteo. The Telegram token and ntfy URL are secrets like the calendar addresses.
- Days are "YYYY-MM-DD" in the settings timezone (`time.ts`), never the container's or the browser's.
- One web bundle: `main.tsx` shows `Wall` on `/wall`, `SettingsPage` elsewhere.
- Umbrel's app proxy skips its login for `/wall`, `/assets/*` and `/api/wall*` (`PROXY_AUTH_WHITELIST` in the store entry). Nothing under `/api/wall` may return the calendar addresses; `/api/settings` stays behind the login.
- npm 11 blocks install scripts; approved ones are pinned in root `package.json` `allowScripts`.
- Always branch and open a PR; the owner merges. Leave one small test behind for non-trivial logic.
