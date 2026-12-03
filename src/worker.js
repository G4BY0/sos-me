/**
 * caution.men — Cloudflare Worker
 *
 * - Serves the site (/public folder) as static assets.
 * - API for the page: /api/unlock, /api/check, /api/sos, /api/track, /api/safe
 * - Telegram bot webhook: /tg/webhook  (commands /help, /reset, /code, ...)
 * - Daily cron: rotates the code automatically every AUTO_ROTATE_DAYS days.
 *
 * Variables (wrangler.toml [vars]):   PUBLIC_URL, TIMEZONE, AUTO_ROTATE_DAYS, LIVE_MINUTES
 * Required secret (set once):          BOT_TOKEN
 * Self-configuring (stored in KV):     TOKEN_SECRET, WEBHOOK_SECRET, OWNER_CHAT_ID
 *   → generated automatically / claimed by the first person to message the bot.
 *   → can still be overridden with `wrangler secret put` if you want.
 * KV namespace binding:                SOS_KV
 */

const DAY = 86_400_000;
const DEVICE_DAYS = 7; // how long a device stays activated
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L to avoid confusion

export default {
  async fetch(req, rawEnv, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;

    try {
      const env = await withConfig(rawEnv);
      ctx.waitUntil(ensureWebhook(env, url).catch((e) => console.warn('webhook', e)));

      if (req.method === 'POST') {
        if (p === '/api/unlock') return await unlock(req, env);
        if (p === '/api/check') return await check(req, env);
        if (p === '/api/sos') return await sos(req, env);
        if (p === '/api/track') return await track(req, env);
        if (p === '/api/safe') return await safe(req, env);
        if (p === '/tg/webhook') return await webhook(req, env, ctx);
      }
      if (req.method === 'GET' && p === '/setup') return await setup(url, env);
      if (p.startsWith('/api/') || p.startsWith('/tg/')) return json({ error: 'not_found' }, 404);
    } catch (err) {
      console.error(err);
      return json({ error: 'server_error' }, 500);
    }

    return rawEnv.ASSETS.fetch(req);
  },

  // Cron: rotates the code once AUTO_ROTATE_DAYS days have passed.
  async scheduled(_event, rawEnv, ctx) {
    const env = await withConfig(rawEnv);
    const days = Number(env.AUTO_ROTATE_DAYS ?? 7);
    if (!days) return;
    const state = await getState(env);
    if (Date.now() - state.rotatedAt < days * DAY - 3_600_000) return;
    const next = await rotate(env, state);
    ctx.waitUntil(
      tg(env, 'sendMessage', {
        chat_id: env.OWNER_CHAT_ID,
        parse_mode: 'HTML',
        text:
          `🔄 <b>${days} days passed: new code</b>\n\n` +
          `Code: <code>${next.code}</code>\n` +
          `All previous devices have been deactivated.\n\n` +
          `Use /share to send someone access.`,
      }),
    );
  },
};

/* ───────────────────────── self-configuration ───────────────────────── */

const randomSecret = () => b64u(crypto.getRandomValues(new Uint8Array(32)));
const usable = (v) => typeof v === 'string' && v.trim() !== '' && v.trim() !== '0';

/**
 * Returns env + TOKEN_SECRET, WEBHOOK_SECRET and OWNER_CHAT_ID.
 * Values set with `wrangler secret put` win; otherwise they come from KV
 * (secrets are generated on first use, the owner is claimed via Telegram).
 */
async function withConfig(env) {
  let cfg = (await env.SOS_KV.get('config', 'json')) || {};
  if (!cfg.tokenSecret || !cfg.webhookSecret) {
    cfg = { ...cfg, tokenSecret: cfg.tokenSecret || randomSecret(), webhookSecret: cfg.webhookSecret || randomSecret() };
    await env.SOS_KV.put('config', JSON.stringify(cfg));
  }
  return {
    ...env,
    TOKEN_SECRET: usable(env.TOKEN_SECRET) ? env.TOKEN_SECRET : cfg.tokenSecret,
    WEBHOOK_SECRET: usable(env.WEBHOOK_SECRET) ? env.WEBHOOK_SECRET : cfg.webhookSecret,
    OWNER_CHAT_ID: usable(env.OWNER_CHAT_ID) ? String(env.OWNER_CHAT_ID).trim() : cfg.ownerChatId || '',
    _cfg: cfg,
  };
}

async function saveConfig(env, patch) {
  const cfg = { ...((await env.SOS_KV.get('config', 'json')) || {}), ...patch };
  await env.SOS_KV.put('config', JSON.stringify(cfg));
  return cfg;
}

/**
 * Registers the Telegram webhook + command menu automatically (no /setup needed).
 * Prefers PUBLIC_URL; uses whatever URL the site was opened on until PUBLIC_URL is reached.
 */
async function ensureWebhook(env, url, force = false) {
  if (!usable(env.BOT_TOKEN)) return null;
  const preferred = env.PUBLIC_URL ? new URL(env.PUBLIC_URL).origin : url.origin;
  const current = env._cfg.webhookUrl;
  const target = `${url.origin}/tg/webhook`;
  const isPreferred = url.origin === preferred;
  const sameBot = env._cfg.webhookToken === tokenId(env);
  if (!force && current && sameBot && (current === target || !isPreferred)) return null;

  const hook = await tg(env, 'setWebhook', {
    url: target,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message'],
  });
  const cmds = await tg(env, 'setMyCommands', { commands: COMMANDS });
  if (hook?.ok) await saveConfig(env, { webhookUrl: target, webhookToken: tokenId(env) });
  return { webhook: hook, commands: cmds };
}

// Identifies the bot token (without storing it) so a new BOT_TOKEN re-registers the webhook.
const tokenId = (env) => String(env.BOT_TOKEN || '').split(':')[0];

/* ───────────────────────── state ───────────────────────── */

async function getState(env) {
  const raw = await env.SOS_KV.get('state', 'json');
  if (raw) return raw;
  const fresh = { code: randomCode(), gen: 1, rotatedAt: Date.now(), paused: false, unlocks: 0, lastSos: 0 };
  await env.SOS_KV.put('state', JSON.stringify(fresh));
  return fresh;
}

const saveState = (env, s) => env.SOS_KV.put('state', JSON.stringify(s));

async function rotate(env, state, code = randomCode()) {
  const next = { ...state, code, gen: state.gen + 1, rotatedAt: Date.now(), unlocks: 0 };
  await saveState(env, next);
  return next;
}

function randomCode(len = 6) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/* ───────────────────────── device tokens ───────────────────────── */

const b64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDecode = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function hmac(env, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.TOKEN_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return b64u(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}

async function makeToken(env, gen) {
  const exp = Date.now() + DEVICE_DAYS * DAY;
  const body = b64u(new TextEncoder().encode(JSON.stringify({ g: gen, exp })));
  return { token: `${body}.${await hmac(env, body)}`, exp };
}

/** Returns {state} if the token is valid for the current cycle, otherwise null. */
async function verifyToken(env, token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (sig !== (await hmac(env, body))) return null;
  let payload;
  try {
    payload = JSON.parse(b64uDecode(body));
  } catch {
    return null;
  }
  if (payload.exp < Date.now()) return null;
  const state = await getState(env);
  if (payload.g !== state.gen) return null; // /reset or rotation happened → locked out
  return { state };
}

/* ───────────────────────── public API ───────────────────────── */

async function unlock(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  if (!(await rateLimit(env, `rl:unlock:${ip}`, 8, 900))) return json({ error: 'too_many' }, 429);

  const { code } = await body(req);
  const state = await getState(env);
  if (!normCode(code) || normCode(code) !== state.code) return json({ error: 'bad_code' }, 401);

  state.unlocks = (state.unlocks || 0) + 1;
  await saveState(env, state);
  return json({ ...(await makeToken(env, state.gen)), paused: state.paused });
}

async function check(req, env) {
  const { token } = await body(req);
  const ok = await verifyToken(env, token);
  if (!ok) return json({ error: 'expired' }, 401);
  return json({ ok: true, paused: ok.state.paused, liveMinutes: liveMinutes(env) });
}

async function sos(req, env) {
  const b = await body(req);
  const ok = await verifyToken(env, b.token);
  if (!ok) return json({ error: 'expired' }, 401);
  if (ok.state.paused) return json({ error: 'paused' }, 423);

  const ip = req.headers.get('cf-connecting-ip') || 'x';
  if (!(await rateLimit(env, `rl:sos:${ip}`, 10, 600))) return json({ error: 'too_many' }, 429);

  const name = clean(b.name, 40) || 'Someone';
  const note = clean(b.note, 200);
  const pos = validPos(b);
  const when = new Date().toLocaleString('en-US', { timeZone: env.TIMEZONE || 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

  const lines = [`🆘 <b>SOS from ${esc(name)}</b>`, `🕐 ${when}`];
  if (pos) {
    lines.push(`📍 <a href="${mapsUrl(pos)}">Open in Google Maps</a>${pos.acc ? ` · ±${Math.round(pos.acc)} m` : ''}`);
  } else {
    lines.push('📍 <i>No location yet — it will arrive as soon as the phone gets one.</i>');
  }
  if (Number.isFinite(b.battery)) lines.push(`🔋 Battery ${Math.round(b.battery * 100)}%`);
  if (note) lines.push(`📝 ${esc(note)}`);
  lines.push('', `<i>Live location for ${liveMinutes(env)} min.</i>`);

  const msg = await tg(env, 'sendMessage', {
    chat_id: env.OWNER_CHAT_ID,
    parse_mode: 'HTML',
    text: lines.join('\n'),
    disable_web_page_preview: true,
  });

  const id = crypto.randomUUID();
  const alert = { id, name, textId: msg?.result?.message_id ?? null, locId: null, at: Date.now() };
  if (pos) alert.locId = await sendLive(env, pos, alert.textId);

  await env.SOS_KV.put(`alert:${id}`, JSON.stringify(alert), { expirationTtl: 2 * 3600 });
  ok.state.lastSos = Date.now();
  await saveState(env, ok.state);

  return json({ ok: true, id, liveMinutes: liveMinutes(env) });
}

async function track(req, env) {
  const b = await body(req);
  if (!(await verifyToken(env, b.token))) return json({ error: 'expired' }, 401);
  const alert = await env.SOS_KV.get(`alert:${b.id}`, 'json');
  if (!alert || alert.closed) return json({ error: 'no_alert' }, 404);
  const pos = validPos(b);
  if (!pos) return json({ error: 'bad_pos' }, 400);

  if (!alert.locId) {
    // The first location arrived after the SOS
    alert.locId = await sendLive(env, pos, alert.textId);
    await env.SOS_KV.put(`alert:${alert.id}`, JSON.stringify(alert), { expirationTtl: 2 * 3600 });
  } else {
    await tg(env, 'editMessageLiveLocation', {
      chat_id: env.OWNER_CHAT_ID,
      message_id: alert.locId,
      latitude: pos.lat,
      longitude: pos.lon,
      horizontal_accuracy: pos.acc ? Math.min(pos.acc, 1500) : undefined,
    });
  }
  return json({ ok: true });
}

async function safe(req, env) {
  const b = await body(req);
  if (!(await verifyToken(env, b.token))) return json({ error: 'expired' }, 401);
  const alert = await env.SOS_KV.get(`alert:${b.id}`, 'json');
  if (!alert || alert.closed) return json({ ok: true });

  if (alert.locId) await tg(env, 'stopMessageLiveLocation', { chat_id: env.OWNER_CHAT_ID, message_id: alert.locId });
  await tg(env, 'sendMessage', {
    chat_id: env.OWNER_CHAT_ID,
    parse_mode: 'HTML',
    text: `✅ <b>${esc(alert.name)} says they're OK.</b>`,
    reply_to_message_id: alert.textId || undefined,
  });
  alert.closed = true;
  await env.SOS_KV.put(`alert:${alert.id}`, JSON.stringify(alert), { expirationTtl: 3600 });
  return json({ ok: true });
}

async function sendLive(env, pos, replyTo) {
  const r = await tg(env, 'sendLocation', {
    chat_id: env.OWNER_CHAT_ID,
    latitude: pos.lat,
    longitude: pos.lon,
    horizontal_accuracy: pos.acc ? Math.min(pos.acc, 1500) : undefined,
    live_period: liveMinutes(env) * 60,
    reply_to_message_id: replyTo || undefined,
  });
  return r?.result?.message_id ?? null;
}

/* ───────────────────────── Telegram bot ───────────────────────── */

const HELP = `<b>🆘 caution.men — commands</b>

/code — show the current code
/share — ready-to-forward message for a friend
/reset — new code and <b>deactivates all</b> devices
/setcode ABC123 — choose the code yourself (also deactivates everything)
/status — overall status
/pause — turn the SOS button off (nobody can send alerts)
/resume — turn it back on
/test — send yourself a sample alert
/help — this help

<b>How it works</b>
1. Give someone the link + the code (/share).
2. They enter it once: their phone stays activated for ${DEVICE_DAYS} days.
3. If they press SOS, you get their name and live location here.
4. When you don't want them bothering you anymore: /reset.
The code also rotates automatically every {ROTATE} days.`;

async function webhook(req, env, ctx) {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });

  const update = await body(req);
  const m = update.message;
  if (!m?.text) return new Response('ok');

  const chatId = String(m.chat.id);
  const reply = (text) => tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true });

  // No owner yet → the first person to message the bot in a private chat becomes the owner.
  if (!env.OWNER_CHAT_ID && m.chat.type === 'private') {
    await saveConfig(env, { ownerChatId: chatId });
    env = { ...env, OWNER_CHAT_ID: chatId };
    await reply('🔐 <b>You are now the owner of this bot.</b>\nOnly you can use its commands and receive alerts.');
  }

  if (chatId !== String(env.OWNER_CHAT_ID)) {
    ctx.waitUntil(reply('This bot is private.'));
    return new Response('ok');
  }

  const [rawCmd, ...args] = m.text.trim().split(/\s+/);
  const cmd = rawCmd.toLowerCase().replace(/@.*$/, '');
  const state = await getState(env);
  const url = env.PUBLIC_URL || 'https://caution.men';
  const rotateDays = Number(env.AUTO_ROTATE_DAYS ?? 7);

  switch (cmd) {
    case '/start':
    case '/help':
      await reply(HELP.replace('{ROTATE}', rotateDays ? String(rotateDays) : '∞ (automatic rotation off)'));
      break;

    case '/code': {
      await reply(`🔑 Current code: <code>${state.code}</code>\n${rotateInfo(state, rotateDays)}`);
      break;
    }

    case '/share':
      await reply(`Forward the message below 👇`);
      await reply(
        `🆘 If you get lost or need help, go to ${url}\n` +
          `Code: <code>${state.code}</code>\n\n` +
          `Enter it once and it stays saved. If anything happens, press and hold the SOS button and I'll get your location.`,
      );
      break;

    case '/reset': {
      const next = await rotate(env, state);
      await reply(
        `🔄 <b>Done.</b> All devices have been deactivated.\n\n` +
          `New code: <code>${next.code}</code>\nUse /share to send it to someone.`,
      );
      break;
    }

    case '/setcode': {
      const code = normCode(args.join(''));
      if (code.length < 4 || code.length > 12) {
        await reply('Usage: <code>/setcode ABC123</code> (4 to 12 letters/digits)');
        break;
      }
      await rotate(env, state, code);
      await reply(`✅ New code: <code>${code}</code>\nAll previous devices have been deactivated.`);
      break;
    }

    case '/status':
      await reply(
        `<b>Status</b>\n` +
          `• SOS button: ${state.paused ? '⏸ paused' : '🟢 active'}\n` +
          `• Code: <code>${state.code}</code>\n` +
          `• ${rotateInfo(state, rotateDays)}\n` +
          `• Activations with this code: ${state.unlocks || 0}\n` +
          `• Last SOS: ${state.lastSos ? new Date(state.lastSos).toLocaleString('en-US', { timeZone: env.TIMEZONE || 'America/Argentina/Buenos_Aires' }) : 'never'}`,
      );
      break;

    case '/pause':
      await saveState(env, { ...state, paused: true });
      await reply('⏸ SOS button paused. Nobody can send you alerts. /resume to turn it back on.');
      break;

    case '/resume':
      await saveState(env, { ...state, paused: false });
      await reply('🟢 SOS button active again.');
      break;

    case '/test':
      await reply(`🆘 <b>SOS from Test</b>\n🕐 now\n📍 <a href="https://maps.google.com/?q=-34.6037,-58.3816">Open in Google Maps</a> · ±12 m\n🔋 Battery 80%\n\n<i>This is a test — this is what alerts look like.</i>`);
      await tg(env, 'sendLocation', { chat_id: chatId, latitude: -34.6037, longitude: -58.3816 });
      break;

    default:
      await reply('Unknown command. Send /help.');
  }
  return new Response('ok');
}

function rotateInfo(state, rotateDays) {
  if (!rotateDays) return 'Automatic rotation is off.';
  const left = Math.max(0, state.rotatedAt + rotateDays * DAY - Date.now());
  const d = Math.floor(left / DAY);
  const h = Math.floor((left % DAY) / 3_600_000);
  return `Rotates automatically in ${d} d ${h} h.`;
}

const COMMANDS = [
  { command: 'help', description: 'How it works and command list' },
  { command: 'code', description: 'Show the current code' },
  { command: 'share', description: 'Message to send a friend' },
  { command: 'reset', description: 'New code + deactivate everyone' },
  { command: 'setcode', description: 'Choose the code manually' },
  { command: 'status', description: 'Overall status' },
  { command: 'pause', description: 'Turn the SOS button off' },
  { command: 'resume', description: 'Turn the SOS button on' },
  { command: 'test', description: 'Test alert' },
];

/**
 * GET /setup?key=WEBHOOK_SECRET — forces the webhook + command menu to be registered again.
 * Normally not needed: it happens automatically the first time the site is opened.
 */
async function setup(url, env) {
  if (url.searchParams.get('key') !== env.WEBHOOK_SECRET) return json({ error: 'forbidden' }, 403);
  return json(await ensureWebhook(env, url, true));
}

/* ───────────────────────── utils ───────────────────────── */

async function tg(env, method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => null);
  if (!data?.ok) console.warn('telegram', method, data?.description);
  return data;
}

async function rateLimit(env, key, max, ttl) {
  const n = Number((await env.SOS_KV.get(key)) || 0);
  if (n >= max) return false;
  await env.SOS_KV.put(key, String(n + 1), { expirationTtl: Math.max(60, ttl) });
  return true;
}

async function body(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

function validPos(b) {
  const lat = Number(b.lat);
  const lon = Number(b.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const acc = Number(b.acc);
  return { lat, lon, acc: Number.isFinite(acc) && acc > 0 ? acc : null };
}

const liveMinutes = (env) => Math.min(Math.max(Number(env.LIVE_MINUTES) || 15, 1), 480);
const mapsUrl = ({ lat, lon }) => `https://maps.google.com/?q=${lat},${lon}`;
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
