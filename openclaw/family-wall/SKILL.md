---
name: family-wall
description: Use for the family's kitchen wall board (Family Wall app on the Umbrel). Read the family calendar for today or the week and add or remove events on it (with reminders), upcoming countdowns (birthdays, holidays, trips), the weather, what's for lunch and dinner, and the grocery lists for each store; add, check off or remove groceries; set or clear a day's lunch or dinner. Use whenever someone asks what's on the calendar, to put something on it, to be reminded of something, what's for lunch or dinner, to add something to the shopping list, or to plan meals.
---

# Family Wall

Family Wall runs on the Umbrel at `http://192.168.0.101:4680`. Use `curl` from the shell. The API needs no login.

## Read the board

```sh
curl -s http://192.168.0.101:4680/api/wall/summary
```

This returns plain text: today's date and timezone, the weather, the next 7 days (each event's local time, title, whose calendar it's on in brackets, and where), each day's lunch and dinner, countdowns, and the grocery list as `id: item, store`. Read it again before you answer. Don't rely on an earlier copy, because the family changes it from the wall.

## Events

The family calendar lives in Family Wall. Its events show in the summary as `[Family #id]` (the name may differ); every other calendar is read-only.

```sh
curl -s -X POST http://192.168.0.101:4680/api/wall/events -H 'content-type: application/json' -d '{"title":"Dentist","date":"2026-12-29","start":"15:00","end":"16:00","who":"Catalina","location":"Smile Dental, 123 Main St","notes":"Bring the insurance card","remind":60}'
curl -s -X POST http://192.168.0.101:4680/api/wall/events -H 'content-type: application/json' -d '{"title":"Grandma visits","date":"2026-12-26","endDate":"2026-12-28"}'   # all day, through the 28th
curl -s -X POST http://192.168.0.101:4680/api/wall/events -H 'content-type: application/json' -d '{"title":"Soccer practice","date":"2027-01-05","start":"17:00","end":"18:30","who":"Catalina","repeat":"weekly","until":"2027-05-25","remind":60}'
curl -s -X PATCH http://192.168.0.101:4680/api/wall/events/ID -H 'content-type: application/json' -d '{"start":"16:00"}'   # change only what is sent
curl -s -X DELETE http://192.168.0.101:4680/api/wall/events/ID
```

- `date` and `endDate` are `YYYY-MM-DD`; `start` and `end` are 24-hour `HH:MM` in the family's timezone. Leave out `start` for an all-day event. Leave out `end` and it lasts an hour; an `end` earlier than `start` means after midnight.
- `who` is whose event it is: one of the "Family members" the summary lists ("Catalina"); the wall shows it before the title in their color. Set it when they say whose it is ("Dr appointment for Catalina") and keep it out of `title`. Anyone not on the list is refused; leave `who` out and say so, or put the name in the title.
- `location` is the place or address. `notes` is anything else worth remembering (what to bring, a confirmation number); it shows when someone taps the event and in the reminder. Write text without ` -` or `://` (the command is refused), and with no single quotes: write "Catalinas" or leave the apostrophe out.
- `remind` is minutes before the start; Family Wall sends it to the family's phones (Telegram and ntfy). For an all-day event it counts back from 8:00 that morning, so `720` is 8 PM the night before. Give timed events `"remind": 60` unless they ask for another time or none; give all-day events a reminder only when asked.
- `repeat` is `daily`, `weekly`, `monthly` or `yearly`, starting on `date`; `every` is the interval (`"every":2` with weekly is every other week); `until` is the last date, left out for no end. A repeating event shows in the summary on each of its days with the same `#id`.
- To change an event, PATCH it with only the fields that change. `null` clears one (`"remind":null`, `"who":null`, `"repeat":null`, `"start":null` makes it all day). Moving `date` or `start` without a new `end` keeps its length. A change to a repeating event changes every time it repeats; there's no changing just one.
- Before changing or removing, read the summary and confirm you have the right `#id`.
- After adding or changing, say back the day, time, repeat and reminder, so a misheard time gets caught.

## Groceries

Write the item the way a person would say it ("Milk", "Sourdough bread"). The family keeps a list per store; the summary names the stores. Put an item on a store's list with `"store"` when they name the store ("add paper towels to Costco"); leave it out when they don't, and it shows on every store's list. Adding something already on that list brings it back instead of listing it twice. To move an item to another store, remove it and add it again. Every call returns the updated list as JSON.

```sh
curl -s -X POST http://192.168.0.101:4680/api/wall/groceries -H 'content-type: application/json' -d '{"name":"Milk"}'
curl -s -X POST http://192.168.0.101:4680/api/wall/groceries -H 'content-type: application/json' -d '{"name":"Paper towels","store":"Costco"}'
curl -s -X PATCH http://192.168.0.101:4680/api/wall/groceries/ID -H 'content-type: application/json' -d '{"done":true}'   # check off; false brings it back
curl -s -X DELETE http://192.168.0.101:4680/api/wall/groceries/ID                                                          # remove a mistake
curl -s -X POST http://192.168.0.101:4680/api/wall/groceries/clear                                                         # drop everything checked off
```

When asked what's on a store's list, give that store's items plus the ones with no store. Get `ID` from the summary. To add several items, make one POST for each. Build the JSON body with proper escaping when a name has quotes or an apostrophe. For example: `-d "$(node -e 'console.log(JSON.stringify({name: process.argv[1]}))' "Annie's mac")"`.

## Lunch and dinner

```sh
curl -s -X PUT http://192.168.0.101:4680/api/wall/dinners/2026-12-24 -H 'content-type: application/json' -d '{"meal":"Tacos"}'        # "" clears it
curl -s -X PUT http://192.168.0.101:4680/api/wall/lunches/2026-12-24 -H 'content-type: application/json' -d '{"meal":"Sandwiches"}'   # same for lunch
```

The summary's "Meals, last 4 weeks" lists what the family ate. Use it to answer "what did we have last week?" and, when asked for ideas, to suggest something they liked but haven't had lately. When they pick a meal, offer to add what it needs to a store's list.

Dates are `YYYY-MM-DD` in the family's timezone, which is shown at the top of the summary. Turn "tomorrow" or "Friday" into a date using the summary's "Today is …" line, not your own clock.

## Limits

- The Google calendars are read-only. You can only add or remove events on the family calendar.
- Never call `/api/settings`. It holds the calendars' secret addresses and is for the owner's settings page only.
- If a calendar shows as "couldn't be read", mention it instead of saying the day is free.
