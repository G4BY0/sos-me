/**
 * caution.men — Cloudflare Worker
 *
 * - Sirve la web (carpeta /public) como static assets.
 * - API para la página: /api/unlock, /api/check, /api/sos, /api/track, /api/safe
 * - Webhook del bot de Telegram: /tg/webhook  (comandos /help, /reset, /code, ...)
 * - Cron diario: rota el código automáticamente cada AUTO_ROTATE_DAYS días.
 *
 * Variables (wrangler.toml [vars]):   PUBLIC_URL, TIMEZONE, AUTO_ROTATE_DAYS, LIVE_MINUTES
 * Secretos (wrangler secret put):      BOT_TOKEN, OWNER_CHAT_ID, TOKEN_SECRET, WEBHOOK_SECRET
 * KV namespace binding:                SOS_KV
 */

const DAY = 86_400_000;
const DEVICE_DAYS = 7; // cuánto dura activado un dispositivo
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I/L para no confundir

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;

    try {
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

    return env.ASSETS.fetch(req);
  },

  // Cron: rota el código si ya pasaron AUTO_ROTATE_DAYS días.
  async scheduled(_event, env, ctx) {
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
          `🔄 <b>Pasaron ${days} días: código nuevo</b>\n\n` +
          `Código: <code>${next.code}</code>\n` +
          `Todos los dispositivos anteriores quedaron desactivados.\n\n` +
          `Usá /share para mandarle el acceso a alguien.`,
      }),
    );
  },
};

/* ───────────────────────── estado ───────────────────────── */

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

/* ───────────────────────── tokens de dispositivo ───────────────────────── */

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

/** Devuelve {state} si el token es válido para el ciclo actual, o null. */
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
  if (payload.g !== state.gen) return null; // hubo /reset o rotación → afuera
  return { state };
}

/* ───────────────────────── API pública ───────────────────────── */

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

  const name = clean(b.name, 40) || 'Alguien';
  const note = clean(b.note, 200);
  const pos = validPos(b);
  const when = new Date().toLocaleString('es-AR', { timeZone: env.TIMEZONE || 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });

  const lines = [`🆘 <b>SOS de ${esc(name)}</b>`, `🕐 ${when}`];
  if (pos) {
    lines.push(`📍 <a href="${mapsUrl(pos)}">Abrir en Google Maps</a>${pos.acc ? ` · ±${Math.round(pos.acc)} m` : ''}`);
  } else {
    lines.push('📍 <i>Sin ubicación todavía — llega apenas el teléfono la consiga.</i>');
  }
  if (Number.isFinite(b.battery)) lines.push(`🔋 Batería ${Math.round(b.battery * 100)}%`);
  if (note) lines.push(`📝 ${esc(note)}`);
  lines.push('', `<i>Ubicación en vivo durante ${liveMinutes(env)} min.</i>`);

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
    // La primera ubicación llegó después del SOS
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
    text: `✅ <b>${esc(alert.name)} avisó que está bien.</b>`,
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

/* ───────────────────────── bot de Telegram ───────────────────────── */

const HELP = `<b>🆘 caution.men — comandos</b>

/code — ver el código actual
/share — mensaje listo para reenviar a un amigo
/reset — código nuevo y <b>desactiva todos</b> los dispositivos
/setcode ABC123 — elegir vos el código (también desactiva todo)
/status — estado general
/pause — apagar el botón SOS (nadie puede mandar alertas)
/resume — volver a prenderlo
/test — mandarte una alerta de prueba
/help — esta ayuda

<b>Cómo funciona</b>
1. Le pasás a alguien la web + el código (/share).
2. Lo pone una vez: su celu queda activado ${DEVICE_DAYS} días.
3. Si toca SOS te llega acá su nombre y ubicación en vivo.
4. Cuando ya no querés que te moleste: /reset.
El código también se renueva solo cada {ROTATE} días.`;

async function webhook(req, env, ctx) {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });

  const update = await body(req);
  const m = update.message;
  if (!m?.text) return new Response('ok');

  const chatId = String(m.chat.id);
  const reply = (text) => tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true });

  if (chatId !== String(env.OWNER_CHAT_ID)) {
    ctx.waitUntil(reply(`Este bot es privado.\n\nSi sos el dueño, tu chat id es: <code>${chatId}</code>\nGuardalo como secreto <code>OWNER_CHAT_ID</code>.`));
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
      await reply(HELP.replace('{ROTATE}', rotateDays ? String(rotateDays) : '∞ (rotación automática apagada)'));
      break;

    case '/code': {
      await reply(`🔑 Código actual: <code>${state.code}</code>\n${rotateInfo(state, rotateDays)}`);
      break;
    }

    case '/share':
      await reply(`Reenviá el mensaje de abajo 👇`);
      await reply(
        `🆘 Si te perdés o necesitás ayuda, entrá a ${url}\n` +
          `Código: <code>${state.code}</code>\n\n` +
          `Lo ponés una vez y queda guardado. Si pasa algo, mantené apretado el botón SOS y me llega tu ubicación.`,
      );
      break;

    case '/reset': {
      const next = await rotate(env, state);
      await reply(
        `🔄 <b>Listo.</b> Todos los dispositivos quedaron desactivados.\n\n` +
          `Código nuevo: <code>${next.code}</code>\nUsá /share para pasárselo a alguien.`,
      );
      break;
    }

    case '/setcode': {
      const code = normCode(args.join(''));
      if (code.length < 4 || code.length > 12) {
        await reply('Usá: <code>/setcode ABC123</code> (4 a 12 letras/números)');
        break;
      }
      await rotate(env, state, code);
      await reply(`✅ Código nuevo: <code>${code}</code>\nTodos los dispositivos anteriores quedaron desactivados.`);
      break;
    }

    case '/status':
      await reply(
        `<b>Estado</b>\n` +
          `• Botón SOS: ${state.paused ? '⏸ en pausa' : '🟢 activo'}\n` +
          `• Código: <code>${state.code}</code>\n` +
          `• ${rotateInfo(state, rotateDays)}\n` +
          `• Activaciones con este código: ${state.unlocks || 0}\n` +
          `• Último SOS: ${state.lastSos ? new Date(state.lastSos).toLocaleString('es-AR', { timeZone: env.TIMEZONE || 'America/Argentina/Buenos_Aires' }) : 'nunca'}`,
      );
      break;

    case '/pause':
      await saveState(env, { ...state, paused: true });
      await reply('⏸ Botón SOS en pausa. Nadie puede mandarte alertas. /resume para volver.');
      break;

    case '/resume':
      await saveState(env, { ...state, paused: false });
      await reply('🟢 Botón SOS activo de nuevo.');
      break;

    case '/test':
      await reply(`🆘 <b>SOS de Prueba</b>\n🕐 ahora\n📍 <a href="https://maps.google.com/?q=-34.6037,-58.3816">Abrir en Google Maps</a> · ±12 m\n🔋 Batería 80%\n\n<i>Esto es una prueba, así se ven las alertas.</i>`);
      await tg(env, 'sendLocation', { chat_id: chatId, latitude: -34.6037, longitude: -58.3816 });
      break;

    default:
      await reply('No conozco ese comando. Mandá /help.');
  }
  return new Response('ok');
}

function rotateInfo(state, rotateDays) {
  if (!rotateDays) return 'Rotación automática apagada.';
  const left = Math.max(0, state.rotatedAt + rotateDays * DAY - Date.now());
  const d = Math.floor(left / DAY);
  const h = Math.floor((left % DAY) / 3_600_000);
  return `Se renueva solo en ${d} d ${h} h.`;
}

/** GET /setup?key=WEBHOOK_SECRET — registra el webhook y el menú de comandos. */
async function setup(url, env) {
  if (url.searchParams.get('key') !== env.WEBHOOK_SECRET) return json({ error: 'forbidden' }, 403);
  const hook = await tg(env, 'setWebhook', {
    url: `${url.origin}/tg/webhook`,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message'],
    drop_pending_updates: true,
  });
  const cmds = await tg(env, 'setMyCommands', {
    commands: [
      { command: 'help', description: 'Cómo funciona y lista de comandos' },
      { command: 'code', description: 'Ver el código actual' },
      { command: 'share', description: 'Mensaje para pasarle a un amigo' },
      { command: 'reset', description: 'Código nuevo + desactivar a todos' },
      { command: 'setcode', description: 'Elegir el código a mano' },
      { command: 'status', description: 'Estado general' },
      { command: 'pause', description: 'Apagar el botón SOS' },
      { command: 'resume', description: 'Prender el botón SOS' },
      { command: 'test', description: 'Alerta de prueba' },
    ],
  });
  return json({ webhook: hook, commands: cmds });
}

/* ───────────────────────── utilidades ───────────────────────── */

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
