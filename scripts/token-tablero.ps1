# Orden correcto: primero cuadrar los secretos, luego generar la clave.
# Los secretos se toman del historial de PowerShell; no se escriben, no se imprimen,
# no se guardan en el repo. Tenant y usuario ya estan fijos aqui dentro.

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
$emisor = Join-Path $raiz "scripts/issue-token.mjs"
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"

$tenantId = "16d2cfc1-0128-4e13-9485-d193926cb197"
$userId = "7bfb0d11-6574-44a8-8484-37d444c25e9d"
$scopes = "negocios:read,negocios:write,actividades:read,actividades:write"

if (-not (Test-Path $historial)) {
    throw "No encuentro el historial de PowerShell en: $historial"
}

function Extraer-Valor([string]$linea, [string]$nombre) {
    $valor = $linea -replace ".*$nombre\s*=\s*", ''
    $valor = $valor.Trim() -replace '^["'']+|["'']+$', ''
    return $valor.Trim()
}

# Se recorre de la ultima linea hacia atras y se toma la ultima entrada VALIDA.
# Así los placeholders "<tu ...>" que pegaste antes quedan descartados.
$url = $null
foreach ($m in @(Select-String -Path $historial -Pattern 'DATABASE_ADMIN_URL\s*=')) {
    $valor = Extraer-Valor $m.Line 'DATABASE_ADMIN_URL'
    if ($valor -match '^postgres(ql)?://') { $url = $valor }
}

# El Worker guardo un pepper con "wrangler secret put". Si despues se cambio la variable,
# el valor nuevo NO sirve: hay que usar el que estaba puesto antes de ese comando.
$todas = @(Get-Content $historial)
$indicePut = -1
for ($i = $todas.Count - 1; $i -ge 0; $i--) {
    if ($todas[$i] -match 'wrangler secret put TOKEN_PEPPER') { $indicePut = $i; break }
}

$pepper = $null
if ($indicePut -ge 0) {
    for ($i = $indicePut; $i -ge 0; $i--) {
        if ($todas[$i] -match 'TOKEN_PEPPER\s*=') {
            $valor = Extraer-Valor $todas[$i] 'TOKEN_PEPPER'
            if ($valor -and $valor -notmatch '^<.*>$') { $pepper = $valor; break }
        }
    }
}
if (-not $pepper) {
    foreach ($m in @(Select-String -Path $historial -Pattern 'TOKEN_PEPPER\s*=')) {
        $valor = Extraer-Valor $m.Line 'TOKEN_PEPPER'
        if ($valor -and $valor -notmatch '^<.*>$') { $pepper = $valor }
    }
}

if (-not $url) {
    throw "No hay cadena postgresql valida en el historial. Pegala una vez en tu terminal con: `$env:DATABASE_ADMIN_URL = 'postgresql://...'"
}
if (-not $pepper) {
    throw "No hay TOKEN_PEPPER valido en el historial. Pegalo una vez en tu terminal con: `$env:TOKEN_PEPPER = '...'"
}

Write-Host "OK · secretos cuadrados (valores no mostrados)."
Write-Host $(if ($indicePut -ge 0) { "OK · pepper elegido: el que se subio al Worker." } else { "AVISO · no se encontro el put del pepper; se usa el ultimo valor del historial." })

$env:DATABASE_ADMIN_URL = $url
$env:TOKEN_PEPPER = $pepper

try {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salida = & node $emisor --name "Tablero web" --kind user --scopes $scopes --tenant-id $tenantId --user-id $userId 2>&1
    $codigo = $LASTEXITCODE
    $ErrorActionPreference = $anterior

    if ($codigo -ne 0) {
        $salida | ForEach-Object { Write-Host $_ }
        throw "No se pudo emitir la clave (codigo $codigo)."
    }

    $linea = $salida | Where-Object { "$_" -match 'clave\s*:\s*crm_' } | Select-Object -First 1
    if (-not $linea) {
        throw "El emisor no devolvio una clave; revisa la salida anterior."
    }

    $clave = ("$linea" -replace '^.*clave\s*:\s*', '').Trim()
    if ($clave -notmatch '^crm_[A-Za-z0-9_-]+$') {
        throw "La clave devuelta no tiene el formato esperado. No se copio nada."
    }

    try {
        Set-Clipboard -Value $clave
        Write-Host "OK · clave copiada al portapapeles ($($clave.Length) caracteres)."
        Write-Host "Pegala en el campo Token de acceso de https://crm.fenloravisual.com/app y pulsa Cargar tablero."
    } catch {
        Write-Host "No se pudo usar el portapapeles. La clave es:"
        Write-Host $clave
        Write-Host "Pegala en https://crm.fenloravisual.com/app. No la compartas."
    }
} finally {
    $env:DATABASE_ADMIN_URL = ""
    $env:TOKEN_PEPPER = ""
    $url = $null
    $pepper = $null
}
