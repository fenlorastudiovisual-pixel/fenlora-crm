# Fija la contraseña del dueño para entrar al CRM con correo y contraseña.
# La contraseña se pide dos veces oculta, viaja por stdin al script Node y nunca se muestra,
# nunca se escribe en el historial y nunca queda en una variable de entorno.

$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz
$historial = Join-Path $env:APPDATA "Microsoft\Windows\PowerShell\PSReadLine\ConsoleHost_history.txt"
$ids = Join-Path $raiz "scripts\ids-ventas.mjs"
$fijar = Join-Path $raiz "scripts\fijar-clave.mjs"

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

# La canalización de PowerShell 5.1 añade un BOM (EF BB BF) al escribir en un proceso nativo.
# Ese carácter invisible terminó dentro de la huella PBKDF2 y hacía fallar el login.
# Aquí se escriben los bytes UTF-8 exactos, sin BOM y sin salto de línea, directamente en stdin.
function Ejecutar-Con-Clave([string]$script, [string]$clave) {
    $inicio = [System.Diagnostics.ProcessStartInfo]::new()
    $inicio.FileName = "node"
    $inicio.Arguments = '"' + $script + '"'
    $inicio.UseShellExecute = $false
    $inicio.RedirectStandardInput = $true
    $inicio.RedirectStandardOutput = $true
    $inicio.RedirectStandardError = $true
    $inicio.CreateNoWindow = $true
    $proceso = [System.Diagnostics.Process]::Start($inicio)
    try {
        $bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($clave)
        $proceso.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $proceso.StandardInput.BaseStream.Flush()
        $proceso.StandardInput.Close()
    } finally {
        $clave = $null
        $bytes = $null
    }
    $salida = $proceso.StandardOutput.ReadToEnd()
    $errores = $proceso.StandardError.ReadToEnd()
    $proceso.WaitForExit()
    return @{ salida = $salida; errores = $errores; codigo = $proceso.ExitCode }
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
Write-Host "OK · tenant real resuelto desde la base (sin crear nada)."

$primera = Read-Host -AsSecureString "Escribe la contraseña nueva (se muestra oculta): "
$segunda = Read-Host -AsSecureString "Repite la contraseña nueva (se muestra oculta): "
$clave = [System.Net.NetworkCredential]::new("", $primera).Password
$confirmacion = [System.Net.NetworkCredential]::new("", $segunda).Password
if ($clave -cne $confirmacion) {
    $clave = $null
    $confirmacion = $null
    throw "Las dos contraseñas no coinciden. No se guardó nada."
}
$confirmacion = $null

$res = Ejecutar-Con-Clave -script $fijar -clave $clave
$clave = $null

if ($res.codigo -ne 0) {
    $res.salida.Trim() | Write-Host
    if ($res.errores) { $res.errores.Trim() | Write-Host }
    throw "No se pudo fijar la contraseña. No se muestra ningún valor."
}
$res.salida.Trim() | Write-Host
$env:DATABASE_ADMIN_URL = ""
Write-Host "Listo. Entra en https://crm.fenloravisual.com/app con fenlorastudiovisual@gmail.com y tu contraseña."
