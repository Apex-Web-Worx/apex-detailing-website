# Tony Hours

Location-based work hour tracker for shifts at **Tony**.

## What it does

- Pins a workplace geofence (default name: Tony)
- Auto clock-in when you arrive, auto clock-out when you leave
- Splits counted time into **day** vs **night** (night = **10:00 PM – 6:00 AM**)
- Adds finished shifts to **Google Calendar** (and optional `.ics` download)

## Run locally

```bash
pnpm install
cd artifacts/tony-hours
PORT=4177 BASE_PATH=/ pnpm dev
```

Open `http://localhost:4177`.

## First-time setup on your phone

1. Open the app and allow location access
2. Tap **Use my current location as Tony** while standing at work
3. Keep **Auto-track by location** and **Auto-add finished shifts to Google Calendar** on
4. Leave the page open (or add to Home Screen) while you work

Manual **Clock in / Clock out** always works if GPS is flaky.
