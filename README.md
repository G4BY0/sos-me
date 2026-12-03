<div align="center">

# 🆘 caution.men

**Live:** https://caution.men

**One button. Your location, instantly, to the person who's got your back.**

A minimalist web app (dark mode, Apple-inspired design) with a single SOS button.
When someone holds it down, **you get a Telegram message** with their name and their **live location**.

</div>

---

## What is it for?

You go out with a friend to a club, a concert, anywhere. You send them the link and a code.
If they get lost or need help, they open the page, hold down **SOS**, and you receive:

- 🧑 their name
- 📍 their location (Google Maps link + **live location** in Telegram for 15 min)
- 🔋 their battery level
- 📝 an optional note ("I'm at the club entrance")

When you no longer want that person to be able to send you alerts, just send **`/reset`** to the bot:
a new code is generated and **every previously activated phone is locked out**.
On top of that, the code **rotates automatically every 7 days**.

## Features

| | |
|---|---|
| 🔑 **Code access** | Entered once. The phone stays activated for 7 days. |
| ✋ **Press and hold** | 1.6 s to send — prevents accidental alerts. |
| 📡 **Live location** | Updates on the Telegram map every 15 s for 15 min. |
| ✅ **"I'm OK"** | Stops live location and tells you it was a false alarm / all good now. |
| 📶 **No signal** | If there's no connection, it keeps retrying until the alert goes through. |
| ☎️ **Call 911** | Shortcut right on the alert screen. |
| 🔄 **Auto rotation** | New code every 7 days (configurable). |
| ⏸ **Pause** | `/pause` turns the button off when you don't want any alerts. |
| 📱 **Installable** | Can be added to the home screen like a native app (PWA). |
| 🔒 **Private** | Location is only sent when SOS is pressed. Nothing is stored for more than 2 h. |

## Bot commands

| Command | What it does |
|---|---|
| `/help` | Explanation and command list |
| `/code` | Shows the current code and when it rotates |
| `/share` | Builds a ready-to-forward message for your friend |
| `/reset` | New code + deactivates **all** devices |
| `/setcode ABC123` | Pick the code yourself (also deactivates everything) |
| `/status` | Status, activation count, last SOS |
| `/pause` / `/resume` | Turn the SOS button off / on |
| `/test` | Sends you a sample alert |

## Stack

- **Cloudflare Workers** (free tier) — serves the site, the API and the bot webhook. No server to maintain.
- **Cloudflare KV** — stores the current code and active alerts.
- **Telegram Bot API** — messages + live location.
- **Plain HTML/CSS/JS** — no frameworks, loads instantly.

```
public/              the web app (index.html, styles.css, app.js, PWA)
src/worker.js        API + Telegram bot + rotation cron
scripts/secrets.ps1  one-time script to store the bot token
docs/                detailed guides
wrangler.toml        Cloudflare configuration
```

## Quick start

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SOS_KV      # paste the id into wrangler.toml
npm run deploy
npx wrangler secret put BOT_TOKEN            # the only secret — set it once
```

Then open the site once and send `/start` to your bot. That's it:

- The signing key and webhook key are **generated automatically** and stored in KV.
- The bot **registers its own webhook and command menu** the first time the site is opened.
- The **first person to message the bot becomes its owner** (you).
- Secrets **survive every deploy** — you never have to set them again.

👉 Full step-by-step guide (creating the bot, getting your chat id, connecting a domain): **[docs/SETUP.md](docs/SETUP.md)**

## Documentation

- [docs/SETUP.md](docs/SETUP.md) — step-by-step installation and deployment
- [docs/BOT.md](docs/BOT.md) — using the bot day to day
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how it works under the hood, security and privacy

## ⚠️ Disclaimer

This is a personal tool for friends to look out for each other. **It does not replace emergency services.**
If someone is in danger, call your local emergency number (**911** in Argentina).

## License

[MIT](LICENSE)
