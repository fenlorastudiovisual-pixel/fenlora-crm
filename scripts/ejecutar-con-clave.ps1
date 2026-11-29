# Envío seguro de la contraseña a un script Node por stdin.
# PowerShell 5.1 añade un BOM (EF BB BF) al canalizar texto a un proceso nativo; eso corrompía la
# huella PBKDF2. Aquí se escriben los bytes UTF-8 exactos, sin BOM y sin salto de línea.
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
