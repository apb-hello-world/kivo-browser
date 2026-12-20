# Run in an interactive Windows terminal. The plugin never reads the clipboard.
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'Kivo\Codex'
$file = Join-Path $folder 'connection.dpapi'
if (Test-Path -LiteralPath $file) { throw 'Already paired. Revoke the old connection and remove connection.dpapi before pairing again.' }
$secret = Read-Host 'Paste the token from Kivo Settings > MCP > Setup' -AsSecureString
try {
    if ([Net.NetworkCredential]::new('', $secret).Password -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid Kivo token' }
    [void][IO.Directory]::CreateDirectory($folder)
    $stream = [IO.File]::Open($file, 'CreateNew', 'Write', 'None')
    try {
        $bytes = [Text.Encoding]::ASCII.GetBytes((ConvertFrom-SecureString $secret))
        $stream.Write($bytes, 0, $bytes.Length)
    } finally { $stream.Dispose() }
} finally { $secret.Dispose() }
Write-Host 'Paired for this Windows account. Clear the token from the clipboard.'
