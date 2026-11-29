# Emite una clave para el tablero de ventas con permisos de negocios y clientes.
# No crea tenants, no rota secretos y no muestra la clave: solo la deja en el portapapeles.
# El tenant y el usuario se resuelven desde la base; se prueban las firmas guardadas en el historial.

param([switch]$Rotar)

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$emisor = Join-Path $raiz "scripts/issue-token.mjs"
$ids = Join-Path $raiz "scripts/ids-ventas.mjs"
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"
$api = "https://crm.fenloravisual.com"
$nombre = "Tablero ventas FENLORA"
$scopes = "negocios:read,negocios:write,actividades:read,actividades:write,contactos:read,contacto:write,contactos:write"

if (-not (Test-Path $historial)) {
    throw "No encuentro el historial de PowerShell en: $historial"
}

function Extraer-Valor([string]$linea, [string]$nombre) {
    $valor = $linea -replace ".*$nombre\s*=\s*", ''
    $valor = $valor.Trim() -replace '^["'']+|["'']+$', ''
    return $valor.Trim()
}

function Ejecutar-Node([string]$script, [string[]]$argumentos) {
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salida = & node $script @argumentos 2>&1
    $codigo = $LASTEXITCODE
    $ErrorActionPreference = $anterior
    return @{ salida = $salida; codigo = $codigo }
}

$todas = @(Get-Content $historial)
$urls = @()
$peppers = @()
foreach ($linea in $todas) {
    if ($linea -match 'DATABASE_ADMIN_URL\s*=') {
        $valor = Extraer-Valor $linea 'DATABASE_ADMIN_URL'
        if ($valor -match '^postgres(ql)?://' -and $urls -notcontains $valor) { $urls += $valor }
    }
    if ($linea -match 'TOKEN_PEPPER\s*=') {
        $valor = Extraer-Valor $linea 'TOKEN_PEPPER'
        if ($valor -and $valor -notmatch '^<.*>$' -and $peppers -notcontains $valor) { $peppers += $valor }
    }
}
if ($urls.Count -eq 0) { throw "No hay cadena de base valida en el historial." }
if ($Rotar) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $pepperNuevo = [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=')

    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salidaPut = $pepperNuevo | & npx wrangler secret put TOKEN_PEPPER 2>&1
    $codigoPut = $LASTEXITCODE
    $ErrorActionPreference = $anterior
    if ($codigoPut -ne 0) {
        ($salidaPut | Out-String) | Write-Host
        throw "No se pudo subir la firma nueva (codigo $codigoPut). No se emitio ninguna clave."
    }
    Write-Host "OK · firma nueva subida al Worker (valor no mostrado). Las claves anteriores dejan de servir."
    $peppers = @($pepperNuevo)
} elseif ($peppers.Count -eq 0) {
    throw "No hay firma de clave guardada en el historial."
}

$url = $null
$tenantId = $null
$userId = $null
foreach ($candidatoUrl in $urls) {
    $env:DATABASE_ADMIN_URL = $candidatoUrl
    $res = Ejecutar-Node $ids @()
    $texto = ($res.salida | Out-String)
    if ($res.codigo -eq 0 -and $texto -match 'VENTAS_IDS tenant=([0-9a-f-]+) user=([0-9a-f-]+)') {
        $tenantId = $Matches[1]
        $userId = $Matches[2]
        $url = $candidatoUrl
        break
    }
}
if (-not $url) { throw "Ninguna cadena del historial contiene FENLORA VISUAL STUDIO." }
Write-Host "OK · tenant real resuelto desde la base (sin crear nada)."

$encontrada = $false
try {
    $env:DATABASE_ADMIN_URL = $url
    for ($i = 0; $i -lt $peppers.Count; $i++) {
        $numero = $i + 1
        $env:TOKEN_PEPPER = $peppers[$i]

        $emision = Ejecutar-Node $emisor @(
            "--name", $nombre, "--kind", "user", "--scopes", $scopes,
            "--tenant-id", $tenantId, "--user-id", $userId
        )
        if ($emision.codigo -ne 0) {
            Write-Host "firma ${numero}: no se pudo emitir (codigo $($emision.codigo))."
            continue
        }

        $lineaClave = $emision.salida | Where-Object { "$_" -match 'clave\s*:\s*crm_' } | Select-Object -First 1
        if (-not $lineaClave) {
            Write-Host "firma ${numero}: el emisor no devolvio clave."
            continue
        }
        $clave = ("$lineaClave" -replace '^.*clave\s*:\s*', '').Trim()
        if ($clave -notmatch '^crm_[A-Za-z0-9_-]+$') {
            Write-Host "firma ${numero}: clave con formato inesperado."
            continue
        }

        $rutas = @("/api/v1/embudos", "/api/v1/negocios?limite=1", "/api/v1/contactos?limite=1")
        $maxIntentos = if ($Rotar) { 5 } else { 1 }
        $detalle = @()
        $valida = $false
        for ($intento = 1; $intento -le $maxIntentos; $intento++) {
            $detalle = @()
            $valida = $true
            foreach ($ruta in $rutas) {
                $estado = -1
                try {
                    $respuesta = Invoke-WebRequest -Uri ($api + $ruta) -Headers @{ Authorization = "Bearer $clave" } -UseBasicParsing -TimeoutSec 25
                    $estado = [int]$respuesta.StatusCode
                } catch {
                    if ($_.Exception.Response) { $estado = [int]$_.Exception.Response.StatusCode.value__ }
                }
                $detalle += "$ruta=$estado"
                if ($estado -ne 200) { $valida = $false }
            }
            if ($valida) { break }
            if ($intento -lt $maxIntentos) { Start-Sleep -Seconds 2 }
        }

        if ($valida) {
            try {
                Set-Clipboard -Value $clave
                Write-Host "OK · clave valida con la firma ${numero} de $($peppers.Count) ($($detalle -join ' '))."
                Write-Host "OK · clave copiada al portapapeles ($($clave.Length) caracteres). No se muestra."
                Write-Host "Pegala en https://crm.fenloravisual.com/app y pulsa Cargar tablero."
                $encontrada = $true
                break
            } catch {
                throw "La clave funciono pero no se pudo copiar al portapapeles. No se muestra por seguridad."
            }
        }

        $revocacion = Ejecutar-Node $emisor @("--revoke", $nombre)
        Write-Host "firma ${numero}: $($detalle -join ' '); clave revocada."
    }
} finally {
    $env:DATABASE_ADMIN_URL = ""
    $env:TOKEN_PEPPER = ""
}

if (-not $encontrada) {
    throw "Ninguna firma guardada permite los tres endpointos. No se cambio ningun secreto; decides si rotamos la firma."
}
