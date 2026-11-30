# Loads the Worker secrets into Cloudflare and connects the Telegram bot.
# Usage (from the project folder):   powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
#
# - TOKEN_SECRET and WEBHOOK_SECRET are generated automatically (random).
# - Prompts for BOT_TOKEN (the one from @BotFather). Input is hidden.
# - OWNER_CHAT_ID: press Enter to keep the one already stored.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$Site = 'https://caution.men'
$Fallback = 'https://sos-me.gabyguereta.workers.dev'   # in case the domain hasn't propagated yet

function New-Secret([int]$n = 40) {
  $chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  $bytes = New-Object byte[] $n
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

function Set-WorkerSecret([string]$name, [string]$value) {
  Write-Host "-> $name" -ForegroundColor Cyan
  $value | npx wrangler secret put $name | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not set $name" }
}

$sec = Read-Host 'Paste the token from @BotFather (BOT_TOKEN)' -AsSecureString
$botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
if ($botToken -notmatch '^\d+:[\w-]{30,}$') { throw 'That does not look like a BotFather token (format 123456:ABC...).' }

$chatId = Read-Host 'Your OWNER_CHAT_ID (press Enter to keep the current one)'

$webhookSecret = New-Secret

Set-WorkerSecret 'BOT_TOKEN' $botToken
if ($chatId) { Set-WorkerSecret 'OWNER_CHAT_ID' $chatId.Trim() }
Set-WorkerSecret 'TOKEN_SECRET' (New-Secret 48)
Set-WorkerSecret 'WEBHOOK_SECRET' $webhookSecret

# Saved only on your machine (git-ignored) in case you need to re-run /setup.
"WEBHOOK_SECRET=$webhookSecret" | Out-File -Encoding utf8 .setup-key

Write-Host '-> Connecting the bot to the site...' -ForegroundColor Cyan
Start-Sleep -Seconds 5   # secrets take a few seconds to apply
$done = $false
foreach ($base in @($Site, $Fallback)) {
  try {
    $r = Invoke-RestMethod "$base/setup?key=$webhookSecret" -TimeoutSec 20
    if ($r.webhook.ok -and $r.commands.ok) {
      Write-Host ''
      Write-Host "Done! Bot connected via $base" -ForegroundColor Green
      Write-Host 'Send /help to your bot on Telegram.' -ForegroundColor Green
      $done = $true; break
    }
    Write-Host "Telegram replied: $($r.webhook.description) $($r.commands.description)" -ForegroundColor Yellow
  } catch {
    Write-Host "$base is not responding yet ($($_.Exception.Message))" -ForegroundColor DarkGray
  }
}
if (-not $done) {
  Write-Host 'Could not connect. Wait a minute and open this in your browser:' -ForegroundColor Yellow
  Write-Host "  $Fallback/setup?key=$webhookSecret"
}
