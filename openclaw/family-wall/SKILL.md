---
name: family-wall
description: Use for the family's kitchen wall board (Family Wall app on the Umbrel). Read the family calendar for today or the week, upcoming countdowns (birthdays, holidays, trips), the weather, what's for lunch and dinner, and the grocery lists for each store; add, check off or remove groceries; set or clear a day's lunch or dinner. Use whenever someone asks what's on the calendar, what's for lunch or dinner, to add something to the shopping list, or to plan meals.
---

# Family Wall

Family Wall runs on the Umbrel at `http://192.168.0.101:4680`. Use `curl` from the shell. The API needs no login.

## Read the board

```sh
curl -s http://192.168.0.101:4680/api/wall/summary
```

This returns plain text: today's date and timezone, the weather, the next 7 days (each event's local time, title, whose calendar it's on in brackets, and where), each day's lunch and dinner, countdowns, and the grocery list as `id: item, store`. Read it again before you answer. Don't rely on an earlier copy, because the family changes it from the wall.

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

Dates are `YYYY-MM-DD` in the family's timezone, which is shown at the top of the summary. Turn "tomorrow" or "Friday" into a date using the summary's "Today is …" line, not your own clock.

## Limits

- The calendars are read-only. You can't add, move or delete calendar events here. If asked, say so and suggest adding it in Google Calendar; it shows on the wall within about 5 minutes.
- Never call `/api/settings`. It holds the calendars' secret addresses and is for the owner's settings page only.
- If a calendar shows as "couldn't be read", mention it instead of saying the day is free.
