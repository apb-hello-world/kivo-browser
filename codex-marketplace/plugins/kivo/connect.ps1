# Keep Codex's stdio session outside the installation directory. Only the
# short-lived authenticated pipe client runs from the installed browser.
$ErrorActionPreference = 'Stop'
$env:PSModulePath = "$PSHOME\Modules"
$utf8 = [Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [Console]::OutputEncoding = $utf8
$reader = [IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
$keyFile = Join-Path $env:LOCALAPPDATA 'Kivo\Codex\connection.dpapi'
$bridge = Join-Path $env:ProgramFiles 'Kivo\runtime\KivoMCP.exe'
if (!(Test-Path -LiteralPath $bridge)) {
    $bridge = Join-Path $env:LOCALAPPDATA 'Programs\Kivo\runtime\KivoMCP.exe'
}
$pending = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
$child = $reply = $hello = $null

function Write-KivoError($requestId) {
    $message = 'Kivo disconnected. Check the connection and verify any pending changes before retrying.'
    [Console]::WriteLine((@{jsonrpc='2.0';id=$requestId;error=@{code=-32000;message=$message}} | ConvertTo-Json -Compress))
}
function Close-KivoPipe {
    if ($script:child) {
        try { if (!$script:child.HasExited) { $script:child.Kill() } } catch {}
        $script:child.Dispose()
        $script:child = $script:reply = $null
    }
    foreach ($requestId in $pending.Values) { Write-KivoError $requestId }
    $pending.Clear()
}
function Open-KivoPipe {
    $start = [Diagnostics.ProcessStartInfo]::new($bridge)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $start.RedirectStandardOutput = $true
    $start.StandardOutputEncoding = $utf8
    $secret = ConvertTo-SecureString ([IO.File]::ReadAllText($keyFile))
    try {
        $start.EnvironmentVariables['KIVO_MCP_TOKEN'] = [Net.NetworkCredential]::new('', $secret).Password
        $script:child = [Diagnostics.Process]::Start($start)
    } finally {
        $start.EnvironmentVariables.Remove('KIVO_MCP_TOKEN')
        $secret.Dispose()
    }
    $script:reply = $script:child.StandardOutput.ReadLineAsync()
    if ($hello) {
        # Only repeat the handshake. Never resubmit a tool request.
        $child.StandardInput.WriteLine($hello)
        if (!$reply.Wait(7500) -or !($reply.Result | ConvertFrom-Json).result.protocolVersion) {
            throw 'Handshake failed'
        }
        $child.StandardInput.WriteLine('{"jsonrpc":"2.0","method":"notifications/initialized"}')
        $script:reply = $child.StandardOutput.ReadLineAsync()
        [Console]::WriteLine('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}')
    }
}
try {
    $next = $reader.ReadLineAsync()
    while ($true) {
        if ($child) {
            $which = [Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($reply,$next))
            if ($which -eq 0) {
                $line = $reply.Result
                if (!$line) { Close-KivoPipe; continue }
                $response = $line | ConvertFrom-Json
                if ($null -ne $response.id) {
                    $key = ConvertTo-Json -InputObject $response.id -Compress
                    [void]$pending.Remove($key)
                }
                if ($response.result.protocolVersion) {
                    $response.result.capabilities.tools | Add-Member -NotePropertyName listChanged -NotePropertyValue $true -Force
                    $line = $response | ConvertTo-Json -Depth 16 -Compress
                }
                [Console]::WriteLine($line)
                $reply = $child.StandardOutput.ReadLineAsync()
                continue
            }
        }
        $line = $next.GetAwaiter().GetResult()
        if ($null -eq $line) { break }
        $next = $reader.ReadLineAsync()
        $request = $line | ConvertFrom-Json
        if ($child -and $child.HasExited) { Close-KivoPipe }
        if (!$child -and $null -eq $request.id) { continue }
        if ($null -ne $request.id) {
            $key = ConvertTo-Json -InputObject $request.id -Compress
            $pending[$key] = $request.id
        } elseif ($request.method -eq 'notifications/cancelled') {
            [void]$pending.Remove((ConvertTo-Json -InputObject $request.params.requestId -Compress))
        }
        try {
            if (!$child) { Open-KivoPipe }
            if ($request.method -eq 'initialize') { $hello = $line }
            $child.StandardInput.WriteLine($line)
        } catch { Close-KivoPipe }
    }
} finally { Close-KivoPipe }
