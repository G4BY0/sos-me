# Carga los secretos del Worker en Cloudflare y conecta el bot de Telegram.
# Uso (desde la carpeta del proyecto):   powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
#
# - TOKEN_SECRET y WEBHOOK_SECRET se generan solos (aleatorios).
# - BOT_TOKEN te lo pide (el que te dio @BotFather). No se muestra en pantalla.
# - OWNER_CHAT_ID: Enter para dejar el que ya está cargado.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$Site = 'https://caution.men'
$Fallback = 'https://sos-me.gabyguereta.workers.dev'   # por si el dominio todavía no propagó

function New-Secret([int]$n = 40) {
  $chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  $bytes = New-Object byte[] $n
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

function Set-WorkerSecret([string]$name, [string]$value) {
  Write-Host "-> $name" -ForegroundColor Cyan
  $value | npx wrangler secret put $name | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "No se pudo cargar $name" }
}

$sec = Read-Host 'Pegá el token de @BotFather (BOT_TOKEN)' -AsSecureString
$botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)).Trim()
if ($botToken -notmatch '^\d+:[\w-]{30,}$') { throw 'Ese no parece un token de BotFather (formato 123456:ABC...).' }

$chatId = Read-Host 'Tu OWNER_CHAT_ID (Enter para dejar el que ya está)'

$webhookSecret = New-Secret

Set-WorkerSecret 'BOT_TOKEN' $botToken
if ($chatId) { Set-WorkerSecret 'OWNER_CHAT_ID' $chatId.Trim() }
Set-WorkerSecret 'TOKEN_SECRET' (New-Secret 48)
Set-WorkerSecret 'WEBHOOK_SECRET' $webhookSecret

# Se guarda solo en tu compu (está en .gitignore) por si necesitás volver a correr /setup.
"WEBHOOK_SECRET=$webhookSecret" | Out-File -Encoding utf8 .setup-key

Write-Host '-> Conectando el bot a la web...' -ForegroundColor Cyan
Start-Sleep -Seconds 5   # los secretos tardan unos segundos en aplicarse
$done = $false
foreach ($base in @($Site, $Fallback)) {
  try {
    $r = Invoke-RestMethod "$base/setup?key=$webhookSecret" -TimeoutSec 20
    if ($r.webhook.ok -and $r.commands.ok) {
      Write-Host ''
      Write-Host "Listo! Bot conectado vía $base" -ForegroundColor Green
      Write-Host 'Mandale /help a tu bot en Telegram.' -ForegroundColor Green
      $done = $true; break
    }
    Write-Host "Telegram respondió: $($r.webhook.description) $($r.commands.description)" -ForegroundColor Yellow
  } catch {
    Write-Host "$base todavía no responde ($($_.Exception.Message))" -ForegroundColor DarkGray
  }
}
if (-not $done) {
  Write-Host 'No se pudo conectar. Esperá un minuto y abrí esto en el navegador:' -ForegroundColor Yellow
  Write-Host "  $Fallback/setup?key=$webhookSecret"
}
