# Using the bot (cheat sheet)

> The bot replies in Spanish. This guide explains what each command does.

## Day to day

1. **Before going out:** send `/share` and forward the message to your friend.
2. **Your friend:** opens the link, enters the code and their name. Done — their phone stays activated for 7 days.
   Suggest they add it to their home screen (Share → *Add to Home Screen*).
3. **If they need help:** they hold down SOS for ~2 seconds.
4. **You receive:**
   - a message with their name, time, Google Maps link, battery and note;
   - a map with their **live location** that keeps moving for 15 minutes.
5. **If they tap "I'm OK" ("Estoy bien"):** you get a ✅ and the live map stops.
6. **When you don't want them bothering you anymore:** `/reset`. Their phone is deactivated.

## Commands

| Command | What it does |
|---|---|
| `/help` | Explanation and command list |
| `/code` | Current code and how long until it rotates |
| `/share` | Ready-to-forward message (link + code) |
| `/reset` | New random code. **Every** activated phone is locked out |
| `/setcode ABC123` | Same as `/reset` but you choose the code (4–12 letters/digits) |
| `/status` | Whether the button is on, the code, activation count, last SOS |
| `/pause` | Turns the button off: the page shows "paused" and suggests calling 911 |
| `/resume` | Turns it back on |
| `/test` | Sends you a sample alert |

## Code rules

- A phone that already entered the code **won't ask again** for 7 days.
- After `/reset`, `/setcode`, or an automatic rotation, **every** phone has to enter the new code.
- The code rotates on its own every 7 days (at 9:00 AM Argentina time) and the bot sends you the new one.
- Upper/lower case and dashes don't matter.
- 8 failed attempts from the same connection → 15-minute lockout.

## Bot security

The bot **only obeys you** (`OWNER_CHAT_ID`). If anyone else messages it, it replies that it's private and does nothing.
