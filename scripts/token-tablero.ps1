# Genera la clave del tablero y la deja en el portapapeles.
# No hay valores que reemplazar: tenant y usuario ya estan fijos.
# La clave no se imprime, no se guarda en el repo y no se envia a ningun sitio.

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
$emisor = Join-Path $raiz "scripts/issue-token.mjs"

$tenantId = "16d2cfc1-0128-4e13-9485-d193926cb197"
$userId = "7bfb0d11-6574-44a8-8484-37d444c25e9d"
$scopes = "negocios:read,negocios:write,actividades:read,actividades:write"

$faltan = @()
if (-not $env:DATABASE_ADMIN_URL) { $faltan += "DATABASE_ADMIN_URL" }
if (-not $env:TOKEN_PEPPER) { $faltan += "TOKEN_PEPPER" }
if ($faltan.Count -gt 0) {
    throw "Faltan variables en esta terminal: $($faltan -join ', '). No las escribas en el chat ni en un archivo del repo."
}

$salida = & node $emisor --name "Tablero web" --kind user --scopes $scopes --tenant-id $tenantId --user-id $userId 2>&1
$codigo = $LASTEXITCODE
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
