# Genera la clave del tablero y la deja en el portapapeles.
# No hay nada que reemplazar: tenant y usuario ya estan fijos aqui dentro.
# Te pregunta los dos secretos de forma oculta y borra las variables al terminar.
# La clave no se guarda en el repo ni se envia a ningun sitio.

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
$emisor = Join-Path $raiz "scripts/issue-token.mjs"

$tenantId = "16d2cfc1-0128-4e13-9485-d193926cb197"
$userId = "7bfb0d11-6574-44a8-8484-37d444c25e9d"
$scopes = "negocios:read,negocios:write,actividades:read,actividades:write"

# Los valores que hubiera en la terminal se ignoran: los placeholders "<tu ...>" no sirven.
$env:DATABASE_ADMIN_URL = ""
$env:TOKEN_PEPPER = ""

function Convertir-Secreto([System.Security.SecureString]$valor) {
    $puntero = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($valor)
    try {
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($puntero)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($puntero)
    }
}

Write-Host "Pregunta 1 de 2: la cadena de conexion del dueno de Neon (no se ve lo que escribas)."
$cadena = Convertir-Secreto (Read-Host -AsSecureString "Cadena postgresql://")
Write-Host "Pregunta 2 de 2: el TOKEN_PEPPER (no se ve lo que escribas)."
$pepper = Convertir-Secreto (Read-Host -AsSecureString "TOKEN_PEPPER")

$env:DATABASE_ADMIN_URL = $cadena.Trim()
$env:TOKEN_PEPPER = $pepper.Trim()

try {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salida = & node $emisor --name "Tablero web" --kind user --scopes $scopes --tenant-id $tenantId --user-id $userId 2>&1
    $codigo = $LASTEXITCODE
    $ErrorActionPreference = $anterior

    if ($codigo -ne 0) {
        $salida | ForEach-Object { Write-Host $_ }
        throw "No se pudo emitir la clave (codigo $codigo). Revisa los dos valores pegados."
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
    $cadena = $null
    $pepper = $null
}
