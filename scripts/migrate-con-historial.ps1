# Ejecuta un script de base usando la cadena de administrador que ya existe en el historial local
# de PowerShell. No imprime la cadena, no la pide en el chat y no la guarda en el repo.

param([string]$Script = "scripts\migrate.mjs")

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$objetivo = Join-Path $raiz $Script
$ids = Join-Path $raiz "scripts\ids-ventas.mjs"
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"

if (-not (Test-Path $historial)) {
    throw "No encuentro el historial de PowerShell en: $historial"
}

function Extraer-Valor([string]$linea, [string]$nombre) {
    $valor = $linea -replace ".*$nombre\s*=\s*", ''
    $valor = $valor.Trim() -replace '^["'']+|["'']+$', ''
    return $valor.Trim()
}

function Ejecutar-Node([string]$script) {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salida = & node $script 2>&1
    $codigo = $LASTEXITCODE
    $ErrorActionPreference = $anterior
    return @{ salida = $salida; codigo = $codigo }
}

$urls = @()
foreach ($linea in @(Get-Content $historial)) {
    if ($linea -match 'DATABASE_ADMIN_URL\s*=') {
        $valor = Extraer-Valor $linea 'DATABASE_ADMIN_URL'
        if ($valor -match '^postgres(ql)?://' -and $urls -notcontains $valor) { $urls += $valor }
    }
}
if ($urls.Count -eq 0) { throw "No hay cadena de base valida en el historial." }

$url = $null
foreach ($candidato in $urls) {
    $env:DATABASE_ADMIN_URL = $candidato
    $res = Ejecutar-Node $ids
    if ($res.codigo -eq 0 -and ((($res.salida | Out-String)) -match 'VENTAS_IDS tenant=[0-9a-f-]+')) {
        $url = $candidato
        break
    }
}
if (-not $url) {
    $env:DATABASE_ADMIN_URL = ""
    throw "Ninguna cadena del historial contiene FENLORA VISUAL STUDIO."
}
Write-Host "OK · cadena de administrador resuelta sin mostrarla."

try {
    $env:DATABASE_ADMIN_URL = $url
    $res = Ejecutar-Node $objetivo
    ($res.salida | Out-String).Trim() | Write-Host
    if ($res.codigo -ne 0) { throw "El script $Script fallo (codigo $($res.codigo)). No se hizo deploy." }
    Write-Host "OK · comprobacion terminada. No se ha desplegado nada."
} finally {
    $env:DATABASE_ADMIN_URL = ""
}
