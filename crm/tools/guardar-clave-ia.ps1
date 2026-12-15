# Guarda en Netlify (sitio real y de prueba) la clave de la inteligencia artificial
# que usa "Leer pedido". La corre la persona duena de la clave: queda esperando hasta que
# la copie, la guarda, COMPRUEBA que haya quedado y recien ahi dice "Listo". No la muestra
# ni la escribe en ningun archivo. Despues hay que volver a publicar para que la tome.
#   powershell -ExecutionPolicy Bypass -File crm\tools\guardar-clave-ia.ps1
param([string]$Nombre = "ANTHROPIC_API_KEY", [int]$EsperaMinutos = 15)
$registro = Join-Path $env:USERPROFILE "sersale-respaldos\clave-ia.log" # solo el resultado, nunca la clave
function Write-Paso([string]$texto, [string]$color = "White") {
  Write-Host $texto -ForegroundColor $color
  Add-Content -Path $registro -Value ((Get-Date -Format "HH:mm:ss") + " " + $texto) -Encoding utf8
}
New-Item -ItemType Directory -Force (Split-Path $registro) | Out-Null
Set-Content -Path $registro -Value ("Intento del " + (Get-Date -Format "dd/MM/yyyy HH:mm") + " para " + $Nombre) -Encoding utf8

# La sesion de Netlify se inicio dentro de la app de Claude, que guarda su propia copia de
# AppData: desde afuera de la app hay que ir a buscarla ahi.
if (-not (Test-Path (Join-Path $env:APPDATA "netlify\Config\config.json"))) {
  $deLaApp = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Packages") -Filter "Claude_*" -Directory -ErrorAction SilentlyContinue |
    ForEach-Object { Join-Path $_.FullName "LocalCache\Roaming" } |
    Where-Object { Test-Path (Join-Path $_ "netlify\Config\config.json") } | Select-Object -First 1
  if ($deLaApp) { $env:APPDATA = $deLaApp }
}
$carpeta = Join-Path $env:TEMP "sersale-cli"
New-Item -ItemType Directory -Force $carpeta | Out-Null
Set-Location $carpeta
$sitios = [ordered]@{ "sitio real" = "09eb2c26-dea5-4852-bdfd-9805230c1910"; "sitio de prueba" = "d578ac59-1118-4993-b723-ce741aa59a46" }

# Los nombres de las variables que tiene un sitio, o $null si no se pudo leer.
function Get-Variables([string]$sitio) {
  $env:NETLIFY_SITE_ID = $sitio
  $json = (npx -y netlify-cli@latest env:list --json --context production 2>$null) -join "`n"
  try { return @(($json | ConvertFrom-Json -ErrorAction Stop).PSObject.Properties.Name) } catch { return $null }
}

Write-Paso "Conectando con Netlify..."
foreach ($s in $sitios.Keys) {
  if (-not (Get-Variables $sitios[$s])) { Write-Paso "NO SE PUDO entrar a Netlify ($s). No hagas nada mas: avisale a Claude." "Red"; exit 2 }
}
Write-Host ""
Write-Paso "Conectado. AHORA crea la clave y toca COPIAR. Esta ventana la toma sola." "Cyan"

$limite = (Get-Date).AddMinutes($EsperaMinutos)
$clave = ""
while ($clave -notmatch '^sk-ant-[A-Za-z0-9_\-]{20,}$') {
  if ((Get-Date) -gt $limite) { Write-Paso "Se termino el tiempo de espera. Volve a abrir este archivo." "Yellow"; exit 1 }
  Start-Sleep -Milliseconds 700
  try { $clave = ("" + (Get-Clipboard -Raw -ErrorAction Stop)).Trim() } catch { $clave = "" }
}
Write-Paso "Clave recibida. Guardando, no cierres esta ventana..." "Cyan"

$mal = 0
foreach ($s in $sitios.Keys) {
  $env:NETLIFY_SITE_ID = $sitios[$s]
  npx -y netlify-cli@latest env:set $Nombre $clave --secret --context production --force 2>$null | Out-Null
  if ((Get-Variables $sitios[$s]) -contains $Nombre) { Write-Paso "Guardada en el $s." "Green" } else { $mal++; Write-Paso "NO quedo guardada en el $s." "Red" }
}
Write-Host ""
if ($mal -gt 0) { Write-Paso "FALLO. La clave sigue copiada: no copies otra cosa y avisale a Claude." "Red"; exit 3 }
Set-Clipboard -Value " "
Write-Paso "LISTO. Quedo guardada en los dos sitios. Avisale a Claude." "Green"
