# Kivo for Codex (Windows preview)

This private marketplace connects Codex to a local Kivo browser. It requires
PowerShell 7 (`pwsh.exe` on PATH), Kivo installed in its default location,
and a running, paired profile. The catalog contains no account credentials.

## Connect

1. In Kivo, open Settings → MCP → New connection. Select the flows and permissions you want Codex to have. Keep **Ask for new websites** for per-site approval.
2. In a local PowerShell 7 terminal in this directory, run `./pair.ps1`. Paste the token from **Setup → Copy token** at the hidden prompt. Clear the clipboard. Skip this step if you already have Kivo's encrypted Codex pairing.
3. Use one client per connection. If you already use a standalone Kivo MCP entry, disable it before enabling the plugin. Keep the encrypted pairing file.
4. Run `codex plugin marketplace add .` from this directory. In Plugins, select **Kivo Browser** and install **Kivo**, or run `codex plugin add kivo@kivo-browser`.
5. Ask Codex to list the flows it can access. Verify the scope in Kivo before granting additional permissions.

The pairing file is encrypted with Windows DPAPI at
`%LOCALAPPDATA%\Kivo\Codex\connection.dpapi`. Other processes running as the
same Windows user may be able to use it. Never share the file or paste the
token in chat. Revoke access from Kivo Settings → MCP.

## Reconnection

Start Kivo before the initial tool discovery. After a successful handshake
the launcher stays alive over browser restarts, updates and connection edits.
It authenticates again on the next request and signals a tools-list change.
Kivo always enforces the current permissions, even if the client still shows
an old tool list. A disconnected session loses temporary website approvals.

If a call is interrupted, check its outcome in Kivo before retrying. The
launcher never replays actions. If the browser is still restarting, wait for
it to be ready and retry. If initial discovery failed or the old transport
already exited, reload the client once with Kivo open.

## Development

From the browser repo root, run `$env:KIVO_TEST_CODEX='1'; python tests/mcp_reconnect_test.py`
after a fast build with the matching bridge installed. This uses a disposable
profile and Codex home. The plugin is local and has no public listing.
