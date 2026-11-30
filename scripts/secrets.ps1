# Carga los secretos del Worker en Cloudflare.
# Uso (desde la carpeta del proyecto):   powershell -ExecutionPolicy Bypass -File scripts\secrets.ps1
#
# - TOKEN_SECRET y WEBHOOK_SECRET se generan solos (aleatorios).
# - BOT_TOKEN te lo pide (el que te dio @BotFather). No se muestra en pantalla.
# - OWNER_CHAT_ID: si no lo sabés, dejalo vacío; el bot te lo dice después.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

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
$botToken = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if ($botToken -notmatch '^\d+:[\w-]{30,}$') { throw 'Ese no parece un token de BotFather (formato 123456:ABC...).' }

$chatId = Read-Host 'Tu OWNER_CHAT_ID (Enter si no lo sabés todavía)'
if (-not $chatId) { $chatId = '0' }

$webhookSecret = New-Secret

Set-WorkerSecret 'BOT_TOKEN' $botToken
Set-WorkerSecret 'OWNER_CHAT_ID' $chatId
Set-WorkerSecret 'TOKEN_SECRET' (New-Secret 48)
Set-WorkerSecret 'WEBHOOK_SECRET' $webhookSecret

# Se guarda solo en tu compu (está en .gitignore) por si necesitás volver a correr /setup.
"WEBHOOK_SECRET=$webhookSecret" | Out-File -Encoding utf8 .setup-key

Write-Host ''
Write-Host 'Listo. Ahora abrí esta URL UNA vez en el navegador para conectar el bot:' -ForegroundColor Green
Write-Host "  https://sos-me.gabyguereta.workers.dev/setup?key=$webhookSecret"
Write-Host '(cuando conectes tu dominio, repetilo cambiando la primera parte por https://sos.me)'
Write-Host 'La clave quedó guardada en el archivo .setup-key de esta carpeta.'
