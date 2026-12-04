# My hawerz

Location-based + named-event work hour tracker for shifts at **Tony**.

## What it does

1. **Create an event** (e.g. “date with Destiny”) → opens that event’s **clock page**
2. **Start** with Start now, pick a date/time, or phone location at Tony
3. Clock **keeps running overnight** until **you stop it** (no auto-stop at midnight)
4. On stop: count **day / night (10pm–6am) / weekend** hours and add **start → end** to Google Calendar

### Example

Started **Friday 9:00 AM**, stopped **Saturday 1:00 AM**:

| Bucket | Hours |
|--------|-------|
| Total | 16h |
| Day | 13h (9am–10pm) |
| Night | 3h (10pm–1am) |
| Weekday | 15h |
| Weekend | 1h (Sat 12am–1am) |

## Run locally

```bash
pnpm install
cd artifacts/tony-hours
PORT=4177 BASE_PATH=/ pnpm dev
```

Open `http://localhost:4177`.

## First-time setup

1. Create an event with a name + from/till times, **or** clock in at Tony
2. When the event ends, review day / night / weekend totals
3. Confirm Google Calendar to save the counted hours
4. Optionally pin Tony’s location for auto tracking
