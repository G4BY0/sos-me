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

## 4. Load the secrets

**Easy way (Windows):** run the script. It generates the random secrets for you, asks for the bot token, and connects the bot:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
```

**Manually:** each command asks you to paste the value:

```bash
npx wrangler secret put BOT_TOKEN        # the token from BotFather
npx wrangler secret put TOKEN_SECRET     # any long random string
npx wrangler secret put WEBHOOK_SECRET   # another long random string (letters, digits, _ and - only)
npx wrangler secret put OWNER_CHAT_ID    # use 0 for now, you'll change it in step 6
```

To generate random strings in PowerShell:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

## 5. Deploy

```bash
npm run deploy
```

It prints a URL like `https://sos-me.YOUR-USER.workers.dev`. It already works.

Now connect the bot by opening this **once** in your browser (the script does this for you):

```
https://sos-me.YOUR-USER.workers.dev/setup?key=YOUR_WEBHOOK_SECRET
```

It should show `"ok": true` twice (webhook and commands).

## 6. Tell the bot you're the owner

1. Send anything to your bot (e.g. `/start`).
2. Since it doesn't know who you are yet, it replies: *"This bot is private. If you're the owner, your chat id is: 123456789"*.
3. Save it:
   ```bash
   npx wrangler secret put OWNER_CHAT_ID   # paste that number
   ```
4. Send `/help`. Now it replies with the menu. `/code` shows your first code.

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
5. Re-run the setup on the new domain so the webhook points there:
   `https://caution.men/setup?key=YOUR_WEBHOOK_SECRET`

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
| The bot doesn't reply | Re-run `/setup?key=...`. Check logs with `npm run logs`. |
| The bot says it's private to *you* | `OWNER_CHAT_ID` is wrong. |
| The page doesn't ask for location | It must be HTTPS. On iPhone: Settings → Privacy → Location Services → Safari. |
| Alerts arrive without a map | The phone took a while to get a GPS fix; the map arrives as soon as it does. |
