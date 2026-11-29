# Prueba cada pepper guardado en el historial contra la API real.
# Con -Rotar genera uno nuevo, lo sube al Worker y lo usa para la clave.
# -Piloto crea datos ficticios; -Real crea el tenant FENLORA VISUAL STUDIO sin negocios.
# Solo deja en el portapapeles la clave que responde HTTP 200.
# No imprime secretos ni los guarda en el repo.

param([switch]$Rotar, [switch]$Piloto, [switch]$Real)

$debemosRotar = $Rotar -or $Piloto -or $Real

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$emisor = Join-Path $raiz "scripts/issue-token.mjs"
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"
$api = "https://crm.fenloravisual.com/api/v1/embudos"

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
foreach ($linea in $todas) {
    if ($linea -match 'DATABASE_ADMIN_URL\s*=') {
        $valor = Extraer-Valor $linea 'DATABASE_ADMIN_URL'
        if ($valor -match '^postgres(ql)?://' -and $urls -notcontains $valor) { $urls += $valor }
    }
}
if ($urls.Count -eq 0) {
    throw "No hay cadena postgresql valida en el historial. Pegala una vez con: `$env:DATABASE_ADMIN_URL = 'postgresql://...'"
}

# La cadena correcta es la que contiene el tenant y el usuario con los que se emitira el token.
$url = $null
$pruebaDb = Join-Path $raiz "scripts/probar-db.mjs"
foreach ($candidatoUrl in $urls) {
    $env:DATABASE_ADMIN_URL = $candidatoUrl
    $res = Ejecutar-Node $pruebaDb @($tenantId, $userId)
    $texto = ($res.salida | Out-String)
    if ($res.codigo -eq 0 -and $texto -match 'DB_OK tenant=1 user=1') {
        $url = $candidatoUrl
        break
    }
}
if (-not $url) {
    throw "Ninguna cadena del historial contiene este tenant y este usuario. Revisa las lineas DB_OK/DB_FALLO: el Worker y el historial apuntan a bases distintas."
}
Write-Host "OK · base elegida: la que contiene el tenant y el usuario del tablero."

$candidatos = @()
foreach ($linea in $todas) {
    if ($linea -match 'TOKEN_PEPPER\s*=') {
        $valor = Extraer-Valor $linea 'TOKEN_PEPPER'
        if ($valor -and $valor -notmatch '^<.*>$' -and $candidatos -notcontains $valor) {
            $candidatos += $valor
        }
    }
}
if ($debemosRotar) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $pepperNuevo = [Convert]::ToBase64String($bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=')

    $anterior = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $salidaPut = $pepperNuevo | & npx wrangler secret put TOKEN_PEPPER 2>&1
    $codigoPut = $LASTEXITCODE
    $ErrorActionPreference = $anterior
    if ($codigoPut -ne 0) {
        $salidaPut | ForEach-Object { Write-Host $_ }
        throw "No se pudo subir el pepper nuevo al Worker (codigo $codigoPut). No se emitio ninguna clave."
    }
    Write-Host "OK · pepper nuevo subido al Worker (valor no mostrado)."
    $candidatos = @($pepperNuevo)
} elseif ($candidatos.Count -eq 0) {
    throw "No hay TOKEN_PEPPER valido en el historial. Pegalo una vez con: `$env:TOKEN_PEPPER = '...'"
}

if ($Piloto -or $Real) {
    $creador = Join-Path $raiz $(if ($Real) { "scripts/crear-real.mjs" } else { "scripts/crear-piloto.mjs" })
    # Ojo: no llamar a esta variable $piloto ni $real; en PowerShell son las MISMAS variables
    # que los parametros [switch]$Piloto y [switch]$Real (no distingue mayusculas).
    $resCreacion = Ejecutar-Node $creador @()
    if ($resCreacion.codigo -ne 0) {
        ($resCreacion.salida | Out-String) | Write-Host
        throw "No se pudo crear el tenant."
    }
    $prefijo = if ($Real) { 'REAL_OK' } else { 'PILOTO_OK' }
    $lineaCreacion = $resCreacion.salida | Where-Object { "$_" -match "^$prefijo" } | Select-Object -First 1
    if (-not $lineaCreacion -or "$lineaCreacion" -notmatch 'tenant=([0-9a-f-]+) user=([0-9a-f-]+)') {
        throw "El creador no devolvio los UUID esperados."
    }
    $tenantId = $Matches[1]
    $userId = $Matches[2]
    if ($Real) {
        Write-Host "OK · tenant real FENLORA VISUAL STUDIO creado: 1 embudo, 4 etapas y 0 negocios."
    } else {
        Write-Host "OK · piloto ficticio creado: 1 embudo, 4 etapas y 3 negocios marcados como FICTICIO."
    }
}

$maxIntentos = if ($debemosRotar) { 5 } else { 1 }
$env:DATABASE_ADMIN_URL = $url
$encontrada = $false

try {
    for ($i = 0; $i -lt $candidatos.Count; $i++) {
        $numero = $i + 1
        $env:TOKEN_PEPPER = $candidatos[$i]
        $nombre = "$(if ($Real) { 'Tablero FENLORA' } elseif ($Piloto) { 'Tablero piloto' } else { 'Tablero web' }) candidato $numero"

        $emision = Ejecutar-Node $emisor @(
            "--name", $nombre, "--kind", "user", "--scopes", $scopes,
            "--tenant-id", $tenantId, "--user-id", $userId
        )
        if ($emision.codigo -ne 0) {
            Write-Host "candidato ${numero}: no se pudo emitir (codigo $($emision.codigo))."
            continue
        }

        $lineaClave = $emision.salida | Where-Object { "$_" -match 'clave\s*:\s*crm_' } | Select-Object -First 1
        if (-not $lineaClave) {
            Write-Host "candidato ${numero}: el emisor no devolvio clave."
            continue
        }
        $clave = ("$lineaClave" -replace '^.*clave\s*:\s*', '').Trim()
        if ($clave -notmatch '^crm_[A-Za-z0-9_-]+$') {
            Write-Host "candidato ${numero}: clave con formato inesperado."
            continue
        }

        $estado = -1
        $errorApi = ""
        for ($intento = 1; $intento -le $maxIntentos; $intento++) {
            $estado = -1
            $errorApi = ""
            try {
                $respuesta = Invoke-WebRequest -Uri $api -Headers @{ Authorization = "Bearer $clave" } -UseBasicParsing -TimeoutSec 25
                $estado = [int]$respuesta.StatusCode
            } catch {
                if ($_.Exception.Response) {
                    $estado = [int]$_.Exception.Response.StatusCode.value__
                    try {
                        $lector = [System.IO.StreamReader]::new($_.Exception.Response.GetResponseStream())
                        $errorApi = $lector.ReadToEnd()
                        $lector.Dispose()
                    } catch { }
                }
            }
            if ($estado -eq 200) { break }
            if ($intento -lt $maxIntentos) { Start-Sleep -Seconds 2 }
        }

        if ($estado -eq 200) {
            try {
                Set-Clipboard -Value $clave
                Write-Host "OK · clave valida con candidato $numero de $($candidatos.Count) (HTTP 200)."
                Write-Host "OK · clave copiada al portapapeles ($($clave.Length) caracteres)."
                Write-Host "Pegala en https://crm.fenloravisual.com/app y pulsa Cargar tablero."
                $encontrada = $true
                break
            } catch {
                Write-Host "La clave funciono pero no se pudo copiar al portapapeles. La clave es:"
                Write-Host $clave
                $encontrada = $true
                break
            }
        }

        $revocacion = Ejecutar-Node $emisor @("--revoke", $nombre)
        $textoRev = ($revocacion.salida | Out-String)
        $enBD = if ($textoRev -match 'Revocadas') { "si" } else { "no" }
        Write-Host "candidato ${numero}: HTTP $estado $($errorApi.Trim()) · fila creada en la BD consultada: $enBD"
    }
} finally {
    $env:DATABASE_ADMIN_URL = ""
    $env:TOKEN_PEPPER = ""
    $candidatos = $null
}

if (-not $encontrada) {
    throw "Ningun pepper candidato sirvio. Mira las lineas anteriores: si la fila dice 'si' en todas, el pepper del Worker no esta en el historial; si dice 'no', la cadena de Neon apunta a otra base."
}
