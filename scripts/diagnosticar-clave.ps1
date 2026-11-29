# Comprueba, sin mostrar la contraseña, si lo que escribes coincide con la huella guardada.
# Solo imprime booleanos: no modifica la base, no revoca sesiones y no despliega nada.
$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"
$ids = Join-Path $raiz "scripts\ids-ventas.mjs"
$verificar = Join-Path $raiz "scripts\verificar-clave-db.mjs"

. (Join-Path $PSScriptRoot "ejecutar-con-clave.ps1")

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

$primera = Read-Host -AsSecureString "Escribe la contraseña que usas en el navegador (oculta): "
$clave = [System.Net.NetworkCredential]::new("", $primera).Password
$res = Ejecutar-Con-Clave -script $verificar -clave $clave
$clave = $null

if ($res.codigo -ne 0) {
    $res.salida.Trim() | Write-Host
    if ($res.errores) { $res.errores.Trim() | Write-Host }
    $env:DATABASE_ADMIN_URL = ""
    throw "No se pudo comparar la contraseña. No se mostró ningún valor."
}
$res.salida.Trim() | Write-Host
$env:DATABASE_ADMIN_URL = ""
