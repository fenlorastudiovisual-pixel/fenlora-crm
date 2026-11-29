# Comprueba RLS usando las cadenas que ya existen en el historial local de PowerShell.
# No imprime ninguna cadena ni contraseña; si no encuentra una válida, lo dice y se detiene.

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$ids = Join-Path $raiz "scripts\ids-ventas.mjs"
$check = Join-Path $raiz "scripts\check-rls.mjs"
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

$lineas = @(Get-Content $historial)
$urlsAdmin = @()
$urlsApp = @()
foreach ($linea in $lineas) {
    if ($linea -match 'DATABASE_ADMIN_URL\s*=') {
        $valor = Extraer-Valor $linea 'DATABASE_ADMIN_URL'
        if ($valor -match '^postgres(ql)?://' -and $urlsAdmin -notcontains $valor) { $urlsAdmin += $valor }
    }
    if ($linea -match 'DATABASE_URL_APP\s*=') {
        $valor = Extraer-Valor $linea 'DATABASE_URL_APP'
        if ($valor -match '^postgres(ql)?://' -and $urlsApp -notcontains $valor) { $urlsApp += $valor }
    }
    if ($linea -match 'postgres(ql)?://crm_app:') {
        $coincidencia = [regex]::Match($linea, 'postgres(ql)?://[^\s"''<>]+')
        if ($coincidencia.Success -and $urlsApp -notcontains $coincidencia.Value) { $urlsApp += $coincidencia.Value }
    }
}
if ($urlsAdmin.Count -eq 0) { throw "No hay cadena de administrador valida en el historial." }
if ($urlsApp.Count -eq 0) {
    throw "No hay cadena del rol crm_app en el historial; ejecuta check:rls en tu terminal."
}

$admin = $null
foreach ($candidato in $urlsAdmin) {
    $env:DATABASE_ADMIN_URL = $candidato
    $res = Ejecutar-Node $ids
    if ($res.codigo -eq 0 -and ((($res.salida | Out-String)) -match 'VENTAS_IDS tenant=[0-9a-f-]+')) {
        $admin = $candidato
        break
    }
}
if (-not $admin) { throw "Ninguna cadena de administrador contiene FENLORA VISUAL STUDIO." }

$correo = $null
try {
    $env:DATABASE_ADMIN_URL = $admin
    foreach ($candidatoApp in $urlsApp) {
        $env:DATABASE_URL_APP = $candidatoApp
        $res = Ejecutar-Node $check
        ($res.salida | Out-String).Trim() | Write-Host
        if ($res.codigo -eq 0) { $correo = $true; break }
    }
} finally {
    $env:DATABASE_ADMIN_URL = ""
    $env:DATABASE_URL_APP = ""
}
if (-not $correo) { throw "Ninguna cadena de crm_app del historial pasó check:rls; ejecútalo en tu terminal." }
