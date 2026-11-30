# Cómo funciona por dentro

```
 Celular del amigo                    Cloudflare Worker                     Telegram
 ─────────────────                    ─────────────────                     ────────
 public/ (HTML/CSS/JS)  ── POST ──▶   /api/unlock   código → token 7 días
                        ── POST ──▶   /api/sos      ───── sendMessage ─────▶ 🆘 nombre, mapa
                                                    ───── sendLocation ────▶ 📍 en vivo (15 min)
   cada 15 s            ── POST ──▶   /api/track    ── editMessageLiveLocation ▶ 📍 se mueve
                        ── POST ──▶   /api/safe     ── stopMessageLiveLocation ▶ ✅ está bien
                                      /tg/webhook   ◀──── tus comandos (/reset, /help…)
                                      cron diario   ── rotación cada 7 días ──▶ 🔄 código nuevo
                                          │
                                       KV (SOS_KV)
```

## Datos guardados (KV)

| Clave | Contenido | Dura |
|---|---|---|
| `state` | código actual, número de ciclo (`gen`), fecha de rotación, pausa, contador de activaciones, último SOS | siempre |
| `alert:<id>` | id del mensaje de Telegram para poder mover la ubicación en vivo | 2 h |
| `rl:*` | contadores anti-abuso por IP | 10–15 min |

**No se guardan ubicaciones.** Pasan directo a Telegram.

## Cómo se "recuerda" un celular 7 días

Al poner el código bien, el Worker devuelve un **token firmado** (HMAC-SHA256 con `TOKEN_SECRET`) que contiene:

- `g`: el número de ciclo actual
- `exp`: vencimiento (ahora + 7 días)

El celular lo guarda en `localStorage`. En cada pedido el Worker verifica la firma, que no esté vencido
y que `g` sea igual al ciclo actual. `/reset`, `/setcode` y la rotación automática suben el ciclo,
así que **todos los tokens viejos dejan de servir al instante** sin tener que llevar una lista de dispositivos.

## Seguridad

- Secretos fuera del código (`wrangler secret`), `.dev.vars` en `.gitignore`.
- Webhook protegido con `X-Telegram-Bot-Api-Secret-Token` = `WEBHOOK_SECRET`.
- `/setup` requiere `?key=WEBHOOK_SECRET`.
- El bot solo acepta comandos de `OWNER_CHAT_ID`.
- Rate limit: 8 intentos de código / 15 min y 10 SOS / 10 min por IP.
- Códigos sin caracteres confusos (sin 0/O, 1/I/L), 6 caracteres de 31 posibles ≈ 887 millones de combinaciones.
- Nombres y notas se escapan antes de mandarse a Telegram.

## Privacidad

- La página **no** pide ubicación hasta que se toca el chip de ubicación o el botón SOS.
- La ubicación solo se manda mientras hay una alerta activa (máx. `LIVE_MINUTES`) y se corta con "Estoy bien".
- Sin cookies, sin analytics, sin fuentes externas.

## Frontend

- Sin frameworks: `index.html` + `styles.css` + `app.js` (módulo ES).
- Pantallas: carga → código → botón → enviado / pausa.
- Mantener presionado 1,6 s con anillo de progreso (pointer events + `requestAnimationFrame`).
- Si no hay ubicación al tocar SOS espera hasta 5 s y manda igual; la ubicación llega después por `/api/track`.
- Sin señal: reintenta con backoff hasta que el servidor responde.
- Wake Lock para que la pantalla no se apague mientras comparte ubicación.
- Service worker (`sw.js`) para que la página abra aunque haya mala señal (nunca cachea `/api`).
