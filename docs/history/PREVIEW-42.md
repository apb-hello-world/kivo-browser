# Preview 42 · Background page tools

## Preview 42.2 · Missed requests

Check the Cards sidebar for pending requests. After 45 seconds the action is denied. An expired notice remains in the sidebar and the MCP toolbar menu during this browser session, even if the client disconnects. A matching retry replaces the old notice. Pausing, editing or revoking the connection clears its notices.

Select an expired website notice to allow or block future access for that connection, or dismiss it. An expired action never runs again automatically. Ask the agent to retry. Action-only notices can be dismissed without changing any permissions.

## Preview 42.1 · Website permissions

**Ask for new websites** is the default for new connections. Existing Preview 42 connections keep **Approved websites only**. To switch, choose **Settings → MCP → Edit → Website access**, save and reconnect your MCP client. Page tools also require a preset or individual permissions that enable them.

- **Ask for new websites** prompts in Kivo when an agent needs an unfamiliar site. Deny or allow one request, allow until this client disconnects, or remember an approval or block for this exact origin. Saved answers work immediately without a reconnect.
- **Approved websites only** restricts website tools and opening web cards to your list.
- **All websites except blocked** permits public websites, including signed-in content. Local, private or unresolved addresses still need explicit permission. DNS checks are a precaution, not network isolation.

Enter one rule per line. `https://github.com` covers that precise origin, `localhost` covers the host across ports and both web schemes, and `*.example.com` covers subdomains only. To block an entire domain, list both `example.com` and `*.example.com`. **Blocked for all agents** applies across the current Kivo profile. Blocks override approvals. These rules restrict MCP access, not a site's own requests or redirects.

Kivo requests native Windows attention when a permission prompt appears. Windows controls taskbar flashing. Requests expire after 45 seconds. If an agent asks to open a new site, the first prompt includes the URL and the requested site grant. Allow once covers only that request. Further page access can prompt again. Controls, screenshots and navigation keep their own approvals. When editing a connection, review **Individual permissions** to choose separate limits for reading and interacting.

## Try it in Kivo Work

Existing connections retain their current permissions. Open **Settings → MCP → Codex → Edit**. Keep only Kivo Work checked. Enable **Background only**, select **Researcher** or **Developer**, and enter one exact site origin per line. Include the port when using a local development server. For example, `http://localhost:5173` and `http://127.0.0.1:5173` are separate grants. Save and reconnect the MCP client to refresh tool discovery.

Page access includes signed-in information. A grant for `https://github.com` covers any GitHub repository that appears within the shared flow. Use a dedicated flow and only sites you're comfortable sharing. Page content can contain misleading instructions. Treat it as data.

Open your test site in the shared flow, then keep working in another flow. Try “Read the heading in my test card and measure the first button. Leave my active page alone.” Click MCP for activity and pause controls. Shift-click MCP to pause all connections immediately. Resume through Settings. Pausing stops new requests and cancels pending approvals. It cannot reverse a completed page action.

## Access

- Viewer and Organizer have no page tools by default. An empty approved list disables page tools in approved-only mode. Opening a new card also requires the Preview 41 permission.
- Researcher adds text, selection, search, visible controls and links. Developer also adds timing and layout diagnostics, with scrolling allowed. Review individual permissions before saving.
- Background only removes explicit focus, switch, show-canvas and close tools, and protects the selected card against pin, layout, move and split changes. Page actions that change a site require an awake, unselected standalone card. Sleeping cards must be woken manually.
- Navigation, screenshots, viewport changes and control actions require approval each time. Review the origin and action in the corner prompt. It expires after 45 seconds. An unapproved destination blocks further inspection after a redirect. Site grants control agent access, not the website's own outgoing requests.
- Approving a click or edit can change external data, including through site event handlers. Websites may open their own prompts or popups. Never send passwords or sensitive input through these tools.

## Limits

Inspection covers the top document. Text is a bounded Markdown approximation. Links omit queries and fragments. Reinspect after navigation or when a control reference expires. The browser does not expose arbitrary script execution, raw HTML, cookies, network bodies or headers. Console and error diagnostics return metadata only. Resource timings depend on Gecko's available data.

Control actions use DOM events. Synthetic keys are limited to arrows, Home and End. Some sites require real interaction. Form submissions and general link clicks aren't available as button actions. Screenshots are JPEG and deliberately refuse pages with common input or embedded elements. Visible page content may still be sensitive.

Viewport requests require layout permission and 100% zoom. Offscreen sizes are temporary until selection or disconnect. Mounted cards use Kivo's normal sizing. Verify the returned dimensions and matched flag before evaluating a layout.

Run `python tests/mcp_test.py` after a fast build for local loopback testing. Use the packaged runtime as described in PREVIEW-41.md for the upgrade candidate.
