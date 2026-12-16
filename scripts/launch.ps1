param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$url = 'http://127.0.0.1:48371'
function Test-FluxService {
    try { return (Invoke-RestMethod "$url/api/health" -TimeoutSec 1) -eq 'Flux' }
    catch { return $false }
}
try {
    if (!(Test-FluxService)) {
        if (!(Test-Path 'dist/index.html')) { throw 'Falta compilar Flux. Ejecuta npm run build.' }
        $server = Start-Process -FilePath 'node.exe' -ArgumentList 'apps/server/main.ts' -WorkingDirectory $PWD.Path -WindowStyle Hidden -PassThru
        for ($i=0; $i -lt 30; $i++) {
            Start-Sleep -Milliseconds 250
            if (Test-FluxService) { break }
            if ($server.HasExited) { throw 'Flux no pudo iniciar. Revisa Node.js y el puerto 48371.' }
        }
        if (!(Test-FluxService)) { throw 'El servicio local no responde.' }
    }
    if (!$NoBrowser) { Start-Process $url }
} catch {
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show($_.Exception.Message,'Flux.')
    exit 1
}
