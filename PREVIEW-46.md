# Float follow-ups

The global shortcut opens Quick Float. Use Flows to find a flow, web card, note or file across workspaces. Canvas opens inside Quick Float. Page returns to the previous lookup. Page and Canvas remember the current flow and its camera in the Float window. A web tile opens in place when its container matches, with Back available for earlier lookups. Other containers use a companion window. Add note moves an existing unassigned note into the displayed flow. New notes created from the main canvas inherit the current flow.

## Routing backlog

- Offer an opt-in routing condition for the foreground application when the global Float shortcut is pressed. For example, when WoW is active, suggest the WoW flow as the default Keep destination.
- Capture the application before Float takes focus. Match local executable or bundle identifiers on device, with no process history or executable paths synced.
- Keep an explicit destination choice authoritative. Fall back to normal Keep behavior for missing flows, unknown applications and platforms where the foreground app is unavailable.
- Distinguish foreground app context from links opened by other applications. Show the suggested destination before saving.
