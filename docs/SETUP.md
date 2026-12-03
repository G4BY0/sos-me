# Step-by-step setup

Estimated time: 15 minutes. Everything is free except the domain.

## 0. What you need

- [Node.js](https://nodejs.org) 18 or newer
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account
- Telegram on your phone
- (Optional) your own domain, e.g. `caution.men`

## 1. Create the Telegram bot

1. In Telegram, open **@BotFather** and send `/newbot`.
2. Pick a display name (e.g. `My SOS`) and a username ending in `bot` (e.g. `my_sos_bot`).
3. BotFather gives you a **token** like `123456789:AAH...`. Keep it: that's your `BOT_TOKEN`.
4. Open your bot and tap **Start** (otherwise the bot can't message you).

## 2. Install the project

```bash
cd sos-me
npm install
npx wrangler login        # opens the browser to sign in to Cloudflare
```

## 3. Create the database (KV)

```bash
npx wrangler kv namespace create SOS_KV
```

It returns something like `id = "a1b2c3..."`. Put that id in `wrangler.toml` under `[[kv_namespaces]]`.

## 4. Deploy

```bash
npm run deploy
```

It prints a URL like `https://sos-me.YOUR-USER.workers.dev`. The site already works.

## 5. Store the bot token (once)

**Easy way (Windows):**

```powershell
powershell -ExecutionPolicy Bypass -File scriptssecrets.ps1
```

**Manually:**

```bash
npx wrangler secret put BOT_TOKEN        # paste the token from BotFather
```

This is the **only** secret you ever set. It stays stored in Cloudflare across every deploy;
you only set it again if you create a different bot.

Everything else configures itself:

| What | How |
|---|---|
| Device signing key (`TOKEN_SECRET`) | Generated automatically, stored in KV |
| Webhook key (`WEBHOOK_SECRET`) | Generated automatically, stored in KV |
| Webhook + command menu | Registered automatically the first time the site is opened |
| Owner (`OWNER_CHAT_ID`) | Whoever messages the bot first |

> Advanced: any of these can still be forced with `npx wrangler secret put NAME` — a secret always wins over the automatic value.

## 6. Claim the bot

1. Open the site once in a browser (the script does this for you) so the bot connects itself.
2. Open your bot on Telegram and send `/start`.
3. It replies *"You are now the owner of this bot"*. From now on it only obeys you.
4. `/code` shows your first code.

> Claim it right after setting it up: until someone sends the first message, the bot has no owner.

## 7. Connect your domain

1. Buy the domain (Cloudflare Registrar is the easiest; if you bought it elsewhere,
   add it to Cloudflare with **Add a site** and switch the *nameservers* at your registrar).
2. In `wrangler.toml` add, **at the top, before any `[table]`**:
   ```toml
   routes = [{ pattern = "caution.men", custom_domain = true }]
   workers_dev = true   # keep the workers.dev URL as a fallback
   ```
3. Set `PUBLIC_URL` in `wrangler.toml` to your domain (it's the link `/share` sends).
4. Run `npm run deploy` again.
5. Open the site on the new domain once — the bot moves its webhook there automatically.

> A newly registered domain can take from a few minutes to a couple of hours to start resolving.
> The page needs **HTTPS** to request location — Cloudflare provides it automatically.

## 8. Test it

- `/test` in the bot → shows what an alert looks like.
- `/share` → forward the message to a second phone, open the link, enter the code and hold SOS.

## Local development

```bash
cp .dev.vars.example .dev.vars   # fill in the values
npm run dev                      # http://localhost:8787
```

Locally the bot won't receive commands (Telegram can't reach your machine), but the SOS button will still send you messages.

## Settings (`wrangler.toml` → `[vars]`)

| Variable | Default | Purpose |
|---|---|---|
| `PUBLIC_URL` | `https://caution.men` | Link shared by `/share` |
| `TIMEZONE` | `America/Argentina/Buenos_Aires` | Time zone shown in alerts |
| `AUTO_ROTATE_DAYS` | `7` | How often the code rotates automatically (`0` = never) |
| `LIVE_MINUTES` | `15` | How long live location lasts (max 480) |

## Troubleshooting

| Problem | Fix |
|---|---|
| The bot doesn't reply | Open the site once (it re-registers the webhook). Check logs with `npm run logs`. |
| The bot says it's private to *you* | Someone else claimed it first, or the `OWNER_CHAT_ID` secret has another id. Fix with `npx wrangler secret put OWNER_CHAT_ID`. |
| The page doesn't ask for location | It must be HTTPS. On iPhone: Settings → Privacy → Location Services → Safari. |
| Alerts arrive without a map | The phone took a while to get a GPS fix; the map arrives as soon as it does. |
