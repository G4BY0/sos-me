# Uso del bot (machete)

## El día a día

1. **Antes de salir:** mandá `/share` y reenviale el mensaje a tu amigo.
2. **Tu amigo:** abre el link, pone el código y su nombre. Listo, su celu queda activado 7 días.
   Recomendale que la agregue a la pantalla de inicio (Compartir → *Agregar a inicio*).
3. **Si necesita ayuda:** mantiene apretado SOS ~2 segundos.
4. **Te llega:**
   - un mensaje con su nombre, hora, link a Google Maps, batería y nota;
   - un mapa con **ubicación en vivo** que se mueve durante 15 minutos.
5. **Si toca "Estoy bien":** te llega ✅ y el mapa en vivo se corta.
6. **Cuando ya no querés que te moleste:** `/reset`. Su celu queda desactivado.

## Comandos

| Comando | Qué hace |
|---|---|
| `/help` | Explicación y lista de comandos |
| `/code` | Código actual y cuánto falta para que se renueve solo |
| `/share` | Mensaje listo para reenviar (link + código) |
| `/reset` | Código nuevo al azar. **Todos** los celulares activados quedan afuera |
| `/setcode ABC123` | Igual que `/reset` pero elegís vos el código (4–12 letras/números) |
| `/status` | Si el botón está activo, el código, cuántos lo activaron, último SOS |
| `/pause` | Apaga el botón: la página muestra "en pausa" y sugiere llamar al 911 |
| `/resume` | Lo vuelve a prender |
| `/test` | Te manda una alerta de ejemplo |

## Reglas del código

- Un celular que ya puso el código **no lo vuelve a pedir** por 7 días.
- Si hacés `/reset` o `/setcode`, o pasa la rotación automática, **todos** los celulares tienen que poner el código nuevo.
- El código se renueva solo cada 7 días (a las 9:00 hora Argentina). Te llega un mensaje con el nuevo.
- Se aceptan mayúsculas o minúsculas, con o sin guiones.
- 8 intentos fallidos desde la misma conexión → bloqueo de 15 minutos.

## Seguridad del bot

El bot **solo te obedece a vos** (`OWNER_CHAT_ID`). Si otra persona le escribe, le contesta que es privado y no hace nada.
