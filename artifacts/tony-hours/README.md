# Tony Hours

Location-based + named-event work hour tracker for shifts at **Tony**.

## What it does

- Create named events (e.g. **“date with Destiny”**) with **from → till** dates
- Count every hour in that range when the event finishes
- Split time into:
  - **Day** (6:00 AM – 10:00 PM)
  - **Night** (10:00 PM – 6:00 AM)
  - **Weekday** vs **Weekend** (Sat–Sun)
- Add finished events to **Google Calendar** with the full breakdown
- Optional geofence auto clock-in/out at the Tony pin

### Example

Started **Friday 9:00 AM**, ended **Saturday 1:00 AM**:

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
