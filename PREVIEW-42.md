# Preview 42 · Background page tools

## Try it in Kivo Work

Existing connections retain their current permissions. Open **Settings → MCP → Codex → Edit**. Keep only Kivo Work checked. Enable **Background only**, select **Researcher** or **Developer**, and enter one exact site origin per line. Include the port when using a local development server. For example, `http://localhost:5173` and `http://127.0.0.1:5173` are separate grants. Save and reconnect the MCP client to refresh tool discovery.

Page access includes signed-in information. A grant for `https://github.com` covers any GitHub repository that appears within the shared flow. Use a dedicated flow and only sites you're comfortable sharing. Page content can contain misleading instructions. Treat it as data.

Open your test site in the shared flow, then keep working in another flow. Try “Read the heading in my test card and measure the first button. Leave my active page alone.” Click MCP for activity and pause controls. Shift-click MCP to pause all connections immediately. Resume through Settings. Pausing stops new requests and cancels pending approvals. It cannot reverse a completed page action.

## Access

- Viewer and Organizer have no page tools by default. Blank Website access disables all page tools. Opening a new card is still a separate Preview 41 permission.
- Researcher adds text, selection, search, visible controls and links. Developer also adds timing and layout diagnostics, with scrolling allowed. Review individual permissions before saving.
- Background only removes explicit focus, switch, show-canvas and close tools, and protects the selected card against pin, layout, move and split changes. Page actions that change a site require an awake, unselected standalone card. Sleeping cards must be woken manually.
- Navigation, screenshots, viewport changes and control actions require approval each time. Review the origin and action in the corner prompt. It expires after 45 seconds. An unapproved destination blocks further inspection after a redirect. Site grants control agent access, not the website's own outgoing requests.
- Approving a click or edit can change external data, including through site event handlers. Websites may open their own prompts or popups. Never send passwords or sensitive input through these tools.

## Limits

Inspection covers the top document. Text is a bounded Markdown approximation. Links omit queries and fragments. Reinspect after navigation or when a control reference expires. The browser does not expose arbitrary script execution, raw HTML, cookies, network bodies or headers. Console and error diagnostics return metadata only. Resource timings depend on Gecko's available data.

Control actions use DOM events. Synthetic keys are limited to arrows, Home and End. Some sites require real interaction. Form submissions and general link clicks aren't available as button actions. Screenshots are JPEG and deliberately refuse pages with common input or embedded elements. Visible page content may still be sensitive.

Viewport requests require layout permission and 100% zoom. Offscreen sizes are temporary until selection or disconnect. Mounted cards use Kivo's normal sizing. Verify the returned dimensions and matched flag before evaluating a layout.

Run `python mcp_test.py` after a fast build for local loopback testing. Use the packaged runtime as described in PREVIEW-41.md for the upgrade candidate.
