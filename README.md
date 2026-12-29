# Kivo

Kivo is a Firefox-based desktop browser. Read a page full screen, then zoom out to arrange it beside your notes, files and other live pages. When you come back, the cards are where you left them.

**[Try the interactive tour](https://kivo-browser.app/#tour)** · [Guides and FAQ](https://kivo-browser.app/help) · [Changelog](CHANGELOG.md)

**[Download Kivo Beta](https://kivo-browser.app/download)** · Windows x64 and Apple silicon macOS. New profiles require an invitation code. [Join the waitlist](https://kivo-browser.app/) to request access.

Beta 1.1 and later can update in Kivo. From Beta 1, quit Kivo and install the current beta over your existing copy. On Windows, choose the same installer type as before. Keep your existing profile.

Kivo uses a pinned Firefox revision and does not automatically pick up upstream security fixes. Use a separate profile for testing.

## Try a project

1. **Collect sources.** Create a Flow for a trip. Open the route and train times as cards, pin the timetable and save accommodation options to a Library collection.
2. **Keep the context.** Add a linked note to the route. Drag Quick Connect from a page, note or group to another card. Move either end and the line follows.
3. **Make room.** Collapse a group of alternatives into a stack. Use Peek for a quick look at a link or Float to keep the fare visible over a spreadsheet.
4. **Pick up elsewhere.** Use [encrypted sync](docs/sync.md) for your other devices or keep the workspace local. Browsing works without a sync account.

You can also [connect a local agent](https://kivo-browser.app/help#agent-approvals) over MCP. Choose which Flows it can use, review proposed edits together and pause the connection from the toolbar.

Choose a default Flow per workspace and use containers to separate accounts, bookmarks and history. In Beta 1.5, switch between **Flows**, **Page** and **Canvas** in the top toolbar. Use **Find on Canvas** to jump to a page, group, note or file. See [what follows you between devices](docs/sync.md#what-travels-between-devices) for the iPhone and iPad development preview.

## Getting started

- [Build Kivo](docs/build.md) from the pinned Firefox source and the browser code in this repository.
- [Run the tests](tests/README.md) with or without a browser build.
- [Contribute](CONTRIBUTING.md) or trace a feature through the source tree.

## Self-hosted sync

Run [Kivo Cloud](https://github.com/apb-hello-world/kivo-cloud) on a server you control or use a shared folder. [Cloud accounts and administration](docs/cloud-accounts.md) covers sign-in, two-factor authentication, recovery, device access, server backups and updates. You can also keep browser data local.

## Repository guide

| Directory | Contents |
| --- | --- |
| [src](src/) | Browser UI, canvas, storage, sync and agent integration |
| [branding](branding/) | Logos, icons and first-launch assets |
| [packaging](packaging/) | Native launchers, installers, signing and updates |
| [scripts](scripts/) | Windows development launchers |
| [tests](tests/) | Regression tests and browser automation |
| [codex-marketplace](codex-marketplace/) | Codex plugin and local pairing tools |
| [docs](docs/) | Build, performance and release guides, plus historical design notes |

Firefox itself lives in a separate checkout. The [build script](build.ps1) applies Kivo’s changes there. The [release workflow](docs/releases.md) covers packaging for either platform or both.
