# Family Wall

An Umbrel app for a kitchen wall screen: the family's Google calendars and its own family calendar by day, week or month (back to the week after five idle minutes), reminders to Telegram and ntfy, the weather, countdowns, this week's lunches and dinners, and a grocery list per store. Inspired by NetworkChuck's [The Burrow](https://github.com/theNetworkChuck/the-burrow), built small.

- **`/wall`**: the board, sized for any landscape screen (a TV, a touch monitor, a Fire tablet). Tap a day's lunch or dinner to set it; tap a grocery to check it off. It opens without the Umbrel password so the wall device needs no login.
- **`/`**: settings, behind Umbrel's login. Calendars, timezone, weather place, stores, and the same meals and groceries for phones.

## Setup

1. Install from the store, open the app, and for each person add their calendar's **Secret address in iCal format** (Google Calendar on a computer → Settings → the calendar under "Settings for my calendars" → Integrate calendar). Read-only; Google can take a while to publish changes to the feed.
2. Turn on **Count down to its events** for a birthdays, holidays or trips calendar.
3. Set the timezone and a town or zip code for the weather (Open-Meteo, no key).
4. On the wall device, open `http://umbrel.local:4680/wall` full screen. On a Fire or Android tablet, Fully Kiosk Browser keeps it on and full screen.

5. Optionally set night hours: the wall shows only a dim clock then, and a tap wakes it for two minutes. A browser can't turn the backlight off; Fully Kiosk's screen schedule can.

The board refreshes every minute and the calendars every 5 minutes. Anyone on your network can open `/wall` and change meals, groceries and family events; the calendar addresses stay on the signed-in page.

**Backups:** Settings → Backup downloads one JSON file with everything (settings and secrets included, so keep it private) and restores it. Everything lives in `/data/family-wall.db` under the app's data folder, so an Umbrel backup that includes app data covers it too.

## Agent (OpenClaw)

`openclaw/family-wall/SKILL.md` teaches an OpenClaw agent to read the board through `GET /api/wall/summary` (plain text with local times) and to change groceries and meals. Copy that folder to `/data/.openclaw/workspace/skills/` in the OpenClaw app, and change the address in it if the app isn't at `192.168.0.101:4680`.

## Development

Node 26, npm workspaces (`server/`, `web/`). Fastify, SQLite through Node's built-in `node:sqlite`, `ical.js` for the feeds, React + Mantine for the pages.

```sh
npm install
npm run dev        # server on :4680, web on :5173 (open /wall there)
npm test
npm run typecheck
npm run build
```

## Release

CI builds `ghcr.io/suarezluis/family-wall` for amd64 and arm64: `edge` on every `master` push, `X.Y.Z` on a `vX.Y.Z` tag. The Umbrel store entry lives in [SuarezLuis/umbrel-apps](https://github.com/SuarezLuis/umbrel-apps) as `sz-family-wall`. Bump its image tag and `version` together.
