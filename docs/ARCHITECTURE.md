# How it works

```
 Friend's phone                        Cloudflare Worker                        Telegram
 ──────────────                        ─────────────────                        ────────
 public/ (HTML/CSS/JS)  ── POST ──▶    /api/unlock   code → 7-day token
                        ── POST ──▶    /api/sos      ───── sendMessage ───────▶ 🆘 name, map
                                                     ───── sendLocation ──────▶ 📍 live (15 min)
   every 15 s           ── POST ──▶    /api/track    ── editMessageLiveLocation ▶ 📍 moves
                        ── POST ──▶    /api/safe     ── stopMessageLiveLocation ▶ ✅ they're OK
                                       /tg/webhook   ◀──── your commands (/reset, /help…)
                                       daily cron    ── rotate every 7 days ───▶ 🔄 new code
                                           │
                                        KV (SOS_KV)
```

## Stored data (KV)

| Key | Contents | Lifetime |
|---|---|---|
| `config` | auto-generated signing/webhook keys, owner chat id, registered webhook URL | forever |
| `state` | current code, cycle number (`gen`), rotation date, paused flag, activation counter, last SOS | forever |
| `alert:<id>` | Telegram message id, so the live location can be moved | 2 h |
| `rl:*` | per-IP anti-abuse counters | 10–15 min |

**Locations are never stored.** They go straight to Telegram.

## How a phone is "remembered" for 7 days

When the correct code is entered, the Worker returns a **signed token** (HMAC-SHA256 with `TOKEN_SECRET`) containing:

- `g`: the current cycle number
- `exp`: expiry (now + 7 days)

The phone stores it in `localStorage`. On every request the Worker checks the signature, that it hasn't expired,
and that `g` matches the current cycle. `/reset`, `/setcode` and automatic rotation bump the cycle,
so **all old tokens stop working instantly** — no device list needed.

## Security

- Only `BOT_TOKEN` is a Cloudflare secret; the other keys are generated with `crypto.getRandomValues` and kept in KV. Nothing secret is in the repo.
- Ownership is claimed by the first private chat with the bot; a `OWNER_CHAT_ID` secret overrides it.
- Webhook protected with `X-Telegram-Bot-Api-Secret-Token` = `WEBHOOK_SECRET`.
- The webhook registers itself on the first page load (and moves to `PUBLIC_URL` once that domain is reached).
- The bot only accepts commands from `OWNER_CHAT_ID`.
- Rate limits: 8 code attempts / 15 min and 10 SOS / 10 min per IP.
- Codes avoid confusable characters (no 0/O, 1/I/L): 6 characters out of 31 ≈ 887 million combinations.
- Names and notes are HTML-escaped before being sent to Telegram.

## Privacy

- The page does **not** request location until the location chip or the SOS button is pressed.
- Location is only sent while an alert is active (max `LIVE_MINUTES`) and stops on "I'm OK".
- No cookies, no analytics, no third-party fonts.

## Frontend

- No frameworks: `index.html` + `styles.css` + `app.js` (ES module).
- Screens: loading → code → button → sent / paused.
- 1.6 s press-and-hold with a progress ring (pointer events + `requestAnimationFrame`).
- If there's no location yet when SOS fires, it waits up to 5 s and then sends anyway; the location follows via `/api/track`.
- No signal: retries with backoff until the server responds.
- Screen Wake Lock keeps the screen on while sharing location.
- Service worker (`sw.js`) lets the page open on a weak connection (it never caches `/api`).
