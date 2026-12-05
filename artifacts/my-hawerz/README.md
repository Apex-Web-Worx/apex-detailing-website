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

## Run locally (free, no Cursor needed)

```bash
cd artifacts/my-hawerz
npm install
npm run dev
```

Open the local URL Vite prints (default `http://localhost:4178` if `PORT=4178`).

## Free hosting (no Cursor subscription)

This app is a static site + `localStorage`. You own the code on GitHub.

After the **Deploy hawerz** workflow is on `main`:

1. GitHub → repo **Settings → Pages → Source: GitHub Actions**
2. Live at: `https://apex-web-worx.github.io/apex-detailing-website/`

Other free options (same folder `artifacts/my-hawerz`):

- **Cloudflare Pages** or **Netlify** — connect the repo, root dir `artifacts/my-hawerz`, build `npm run build`, output `dist`, `BASE_PATH=/`
- Cursor’s `hawerz.apps.grok.bot` link is optional and tied to Cursor Apps; you can unpublish it anytime in Publish Settings

## First-time setup

1. Create an event, pick calendar dates, clock or enter past hours per day
2. Mark FLY IN / FLY OUT as needed
3. On stop / count: day · night · weekend totals + calendar
4. Optionally search an address for the workplace pin
