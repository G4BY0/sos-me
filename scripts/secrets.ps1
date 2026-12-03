# Stores the Telegram bot token in Cloudflare and wakes the site so the bot connects itself.
# Usage (from the project folder):   powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
#
# You only run this ONCE (or again if you create a new bot). Secrets survive every deploy.
# Everything else (signing key, webhook key, owner) configures itself automatically.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$Site = 'https://caution.men'
$Fallback = 'https://sos-me.gabyguereta.workers.dev'   # in case the domain hasn't propagated yet

$sec = Read-Host 'Paste the token from @BotFather' -AsSecureString
$botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
if ($botToken -notmatch '^\d+:[\w-]{30,}$') { throw 'That does not look like a BotFather token (format 123456:ABC...).' }

Write-Host '-> Saving BOT_TOKEN in Cloudflare...' -ForegroundColor Cyan
$botToken | npx wrangler secret put BOT_TOKEN | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not save BOT_TOKEN' }

Write-Host '-> Waking up the site so the bot connects itself...' -ForegroundColor Cyan
Start-Sleep -Seconds 5   # secrets take a few seconds to apply
$ok = $false
foreach ($base in @($Site, $Fallback)) {
  try { Invoke-WebRequest -UseBasicParsing $base -TimeoutSec 20 | Out-Null; $ok = $true; break }
  catch { Write-Host "$base is not responding yet" -ForegroundColor DarkGray }
}

Write-Host ''
if ($ok) {
  Write-Host 'Done! Open your bot on Telegram and send /start.' -ForegroundColor Green
  Write-Host 'The first person to message it becomes the owner (that should be you).'
} else {
  Write-Host "Saved, but the site didn't answer. Open $Fallback in your browser, then send /start to the bot." -ForegroundColor Yellow
}
