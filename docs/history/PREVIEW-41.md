# Preview 41 · Local MCP for Windows

Kivo can give a local agent access to specific flows in a regular browser profile. It starts with no connections. A connection works while Kivo is running and accepts one client at a time.

## Set up a connection

1. Open **Kivo settings → MCP → New connection**. Name it after the client.
2. Choose a workspace and check the flows it can access. Leave **All flows** unchecked to exclude future flows.
3. Choose a preset and inspect **Individual permissions**. Each permission supports Allow, Ask and Deny.
4. Choose **Create connection**, then **Setup**. Configure the client to launch the displayed KivoMCP.exe path over stdio, with the connection token in its KIVO_MCP_TOKEN environment variable. Clients supporting mcpServers JSON can use **Copy JSON**.
5. Keep the token and exported configuration private. Prefer the client's secret storage. Clear copied secrets from the clipboard and clipboard history. Revoke a compromised connection and create a new one.

Permissions apply to anyone with that token who can reach the local bridge as the same Windows user. The connection name is a label you choose. Use a separate connection for each client. Kivo stores a wrapped token locally using the Windows-backed browser key store. No network listener is required. Agent software may send the data it receives to its own provider.

## Choose access

**Viewer** lists workspace and flow names, card titles and site origins, note and file names, and canvas geometry and connections. Even these details can be sensitive. **Organizer** adds note reading and creation, file attachment, pinning, splitting, moving, arranging and linking items. Linking a note can append a Markdown reference. Other actions such as reading file bytes, opening an address, changing focus or editing an existing note ask first.

Ask prompts are per action. They expire after 45 seconds. Select the **MCP** toolbar button to pause all connections. In Settings, inspect recent activity, resume, edit or revoke. Reconnect the client after pausing, editing permissions or restarting Kivo. Grants and activity stay local. Changes to browser items can sync like manual changes.

## Try it

Grant only **Home → Kivo Work**. Start with “List the flows and cards available to you.” Check that no other flows appear. With Organizer, try “Create a note called Preview 41 test next to the Concepts card, connect them and verify the connection. Leave my active page alone.”

Keep the authorized workspace active for canvas and card operations. Flow creation requires access to all flows. File transfers use base64 content up to 1 MiB per file. Supported attachments include PNG, JPEG, WebP, GIF, TXT, Markdown, PDF, JSON and CSV. The bridge does not accept paths to read from disk. It does not offer page scripting, page text, cookies, stored passwords or private browsing access.

## Development

Run `./build.ps1 -Fast` followed by `python tests/mcp_test.py`. To exercise a packaged runtime, set `$env:KIVO_TEST_STAGE = Get-Content dist/stage.txt -First 1` first. The test creates its own profile, exercises the actual bridge and revokes its temporary grant. It does not configure an agent client.
