<div align="center">

# 🆘 caution.men

**En vivo:** https://caution.men

**Un botón. Tu ubicación, al instante, a quien te cuida.**

Web app minimalista (dark mode, estilo Apple) con un botón SOS.
Cuando alguien lo mantiene presionado, te llega **a tu Telegram** su nombre y su **ubicación en vivo**.

</div>

---

## ¿Para qué sirve?

Salís con un amigo a un boliche, a un recital o a cualquier lado. Le pasás el link y un código.
Si se pierde o necesita ayuda, abre la página, mantiene apretado **SOS** y te llega:

- 🧑 su nombre
- 📍 su ubicación (link a Google Maps + **ubicación en vivo** en Telegram durante 15 min)
- 🔋 su batería
- 📝 una nota opcional ("estoy en la puerta del boliche")

Cuando ya no querés que esa persona te pueda mandar alertas, mandás **`/reset`** al bot y listo:
se genera un código nuevo y **todos los celulares anteriores quedan desactivados**.
Además, el código **se renueva solo cada 7 días**.

## Funciones

| | |
|---|---|
| 🔑 **Acceso por código** | Se pone una sola vez. El celular queda activado 7 días. |
| ✋ **Mantener presionado** | 1,6 s para enviar: evita alertas por un toque sin querer. |
| 📡 **Ubicación en vivo** | Se actualiza en el mapa de Telegram cada 15 s durante 15 min. |
| ✅ **"Estoy bien"** | Corta la ubicación en vivo y te avisa que fue falsa alarma / ya está todo ok. |
| 📶 **Sin señal** | Si no hay conexión, reintenta solo hasta que sale. |
| ☎️ **Llamar al 911** | Acceso directo en la pantalla de alerta. |
| 🔄 **Rotación automática** | Código nuevo cada 7 días (configurable). |
| ⏸ **Pausa** | `/pause` apaga el botón cuando no querés recibir nada. |
| 📱 **Instalable** | Se puede agregar a la pantalla de inicio como una app (PWA). |
| 🔒 **Privado** | La ubicación solo se envía cuando se toca SOS. Nada se guarda más de 2 h. |

## Comandos del bot

| Comando | Qué hace |
|---|---|
| `/help` | Explicación y lista de comandos |
| `/code` | Muestra el código actual y cuándo se renueva |
| `/share` | Te arma un mensaje listo para reenviarle a tu amigo |
| `/reset` | Código nuevo + desactiva **todos** los dispositivos |
| `/setcode ABC123` | Elegís vos el código (también desactiva todo) |
| `/status` | Estado, activaciones, último SOS |
| `/pause` / `/resume` | Apagar / prender el botón SOS |
| `/test` | Te manda una alerta de ejemplo |

## Stack

- **Cloudflare Workers** (gratis) — sirve la web, la API y el webhook del bot. Sin servidor que mantener.
- **Cloudflare KV** — guarda el código actual y las alertas activas.
- **Telegram Bot API** — mensajes + ubicación en vivo.
- **HTML/CSS/JS puro** — sin frameworks, carga instantánea.

```
public/          la web (index.html, styles.css, app.js, PWA)
src/worker.js    API + bot de Telegram + cron de rotación
docs/            guías detalladas
wrangler.toml    configuración de Cloudflare
```

## Puesta en marcha (resumen)

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SOS_KV      # pegá el id en wrangler.toml
npx wrangler secret put BOT_TOKEN
npx wrangler secret put OWNER_CHAT_ID
npx wrangler secret put TOKEN_SECRET
npx wrangler secret put WEBHOOK_SECRET
npm run deploy
# abrir una vez: https://TU-DOMINIO/setup?key=TU_WEBHOOK_SECRET
```

👉 Paso a paso completo (crear el bot, conseguir tu chat id, conectar el dominio): **[docs/SETUP.md](docs/SETUP.md)**

## Documentación

- [docs/SETUP.md](docs/SETUP.md) — instalación y deploy paso a paso
- [docs/BOT.md](docs/BOT.md) — uso del bot y flujo del día a día
- [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) — cómo funciona por dentro, seguridad y privacidad

## ⚠️ Aviso

Esto es una herramienta personal de ayuda entre amigos, **no reemplaza a los servicios de emergencia**.
Si alguien está en peligro, llamá al **911**.

## Licencia

[MIT](LICENSE)
