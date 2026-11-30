# Instalación paso a paso

Tiempo estimado: 15 minutos. Todo es gratis salvo el dominio.

## 0. Lo que necesitás

- [Node.js](https://nodejs.org) 18 o más nuevo
- Una cuenta gratis en [Cloudflare](https://dash.cloudflare.com/sign-up)
- Telegram en el celular
- (Opcional) tu dominio, por ejemplo `caution.men`

## 1. Crear el bot de Telegram

1. En Telegram abrí **@BotFather** y mandá `/newbot`.
2. Elegí un nombre (ej: `Mi SOS`) y un usuario que termine en `bot` (ej: `mi_sos_bot`).
3. BotFather te da un **token** tipo `123456789:AAH...`. Guardalo: es el `BOT_TOKEN`.
4. Abrí tu bot y tocá **Iniciar** (si no, el bot no te puede escribir).

## 2. Instalar el proyecto

```bash
cd sos-me
npm install
npx wrangler login        # se abre el navegador para entrar a Cloudflare
```

## 3. Crear la base de datos (KV)

```bash
npx wrangler kv namespace create SOS_KV
```

Te devuelve algo como `id = "a1b2c3..."`. Copiá ese id en `wrangler.toml`, reemplazando `PEGA_ACA_EL_ID_DEL_KV`.

## 4. Cargar los secretos

**Forma fácil (Windows):** corré el script. Genera solo los secretos aleatorios y te pide el token del bot:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
```

**A mano:** cada comando te pide que pegues el valor:

```bash
npx wrangler secret put BOT_TOKEN        # el token de BotFather
npx wrangler secret put TOKEN_SECRET     # cualquier texto largo y aleatorio
npx wrangler secret put WEBHOOK_SECRET   # otro texto largo y aleatorio (solo letras, números, _ y -)
npx wrangler secret put OWNER_CHAT_ID    # por ahora poné 0, lo cambiamos en el paso 6
```

Para generar textos aleatorios en PowerShell:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | % {[char]$_})
```

## 5. Publicar

```bash
npm run deploy
```

Te muestra una URL tipo `https://sos-me.TU-USUARIO.workers.dev`. Ya funciona.

Ahora conectá el bot abriendo **una vez** en el navegador:

```
https://sos-me.TU-USUARIO.workers.dev/setup?key=TU_WEBHOOK_SECRET
```

Tiene que mostrar `"ok": true` dos veces (webhook y comandos).

## 6. Decirle al bot que vos sos el dueño

1. Mandale cualquier cosa a tu bot (ej: `/start`).
2. Como todavía no sabe quién sos, te responde: *“Este bot es privado. Tu chat id es: 123456789”*.
3. Cargalo:
   ```bash
   npx wrangler secret put OWNER_CHAT_ID   # pegá ese número
   ```
4. Mandá `/help`. Ahora te responde con el menú. Con `/code` ves el primer código.

## 7. Conectar tu dominio (caution.men)

1. Comprá el dominio (en Cloudflare Registrar es lo más fácil; si lo compraste en otro lado,
   agregalo a Cloudflare con **Add a site** y cambiá los *nameservers* donde lo compraste).
2. En `wrangler.toml` agregá:
   ```toml
   routes = [{ pattern = "caution.men", custom_domain = true }]   # arriba de todo, antes de [assets]
   ```
3. `npm run deploy` otra vez.
4. Volvé a correr el setup con el dominio nuevo para que el webhook apunte ahí:
   `https://caution.men/setup?key=TU_WEBHOOK_SECRET`
5. Si tu dominio no es `caution.men`, cambiá `PUBLIC_URL` en `wrangler.toml` (es el link que arma `/share`).

> La web necesita **HTTPS** para pedir la ubicación. Cloudflare lo pone solo.

## 8. Probar

- `/test` en el bot → te muestra cómo se ve una alerta.
- `/share` → reenviá el mensaje a un segundo celular, abrí el link, poné el código y mantené SOS.

## Desarrollo local

```bash
cp .dev.vars.example .dev.vars   # completá los valores
npm run dev                      # http://localhost:8787
```

En local el bot no recibe comandos (Telegram no llega a tu compu), pero el botón SOS sí te manda mensajes.

## Ajustes (`wrangler.toml` → `[vars]`)

| Variable | Default | Para qué |
|---|---|---|
| `PUBLIC_URL` | `https://caution.men` | Link que se comparte con `/share` |
| `TIMEZONE` | `America/Argentina/Buenos_Aires` | Hora que aparece en las alertas |
| `AUTO_ROTATE_DAYS` | `7` | Cada cuántos días cambia el código solo (`0` = nunca) |
| `LIVE_MINUTES` | `15` | Duración de la ubicación en vivo (máx. 480) |

## Problemas comunes

| Problema | Solución |
|---|---|
| El bot no responde | Repetí `/setup?key=...`. Revisá logs con `npm run logs`. |
| "Este bot es privado" a vos | `OWNER_CHAT_ID` mal cargado. |
| No pide ubicación | Tiene que ser HTTPS. En iPhone: Ajustes → Privacidad → Localización → Safari. |
| Llegan alertas sin mapa | El celu tardó en conseguir GPS; el mapa llega solo apenas lo consigue. |
