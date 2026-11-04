# Lee los dos valores con el Read-Host de PowerShell (ocultos, y el pegado funciona como en cualquier
# comando) y corre la comprobacion de aislamiento. El modo oculto de Node no acepta pegado en todas las
# consolas, y ahi es donde se perdian los caracteres.
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot

function Desproteger($seguro) {
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::FreeBSTR($bstr) }
}

if ($env:DATABASE_ADMIN_URL) {
  $admin = $env:DATABASE_ADMIN_URL
} else {
  $admin = Desproteger (Read-Host 'Pega la cadena del dueno de Neon (boton Connect de Overview)' -AsSecureString)
}

if ($env:DATABASE_URL_APP) {
  $app = $env:DATABASE_URL_APP
} else {
  $pass = Desproteger (Read-Host 'Contrasena de crm_app, o su cadena completa (Copy snippet de Neon)' -AsSecureString)
  if (-not $pass) { Write-Error 'Quedo vacia: pega la contrasena que imprimo el script al crear el rol.'; exit 1 }
  if ($pass -match '^postgres(ql)?://') {
    # La consola de Neon ya arma la cadena del rol: copiarla entera evita reconstruirla a mano.
    $app = $pass
  } else {
    Write-Host "  leidos $($pass.Length) caracteres (el generador escribe 32)"
    $inicio = $admin.IndexOf('://') + 3
    $arroba = $admin.IndexOf('@', $inicio)
    if ($arroba -lt 0) { Write-Error 'La cadena del dueno no trae @: no es una cadena de conexion.'; exit 1 }
    $app = 'postgresql://crm_app:' + [Uri]::EscapeDataString($pass) + '@' + $admin.Substring($arroba + 1)
  }
}

$env:DATABASE_ADMIN_URL = $admin
$env:DATABASE_URL_APP = $app
Push-Location $raiz
node scripts/check-rls.mjs
$codigo = $LASTEXITCODE
Pop-Location
Remove-Item Env:DATABASE_ADMIN_URL, Env:DATABASE_URL_APP
exit $codigo
