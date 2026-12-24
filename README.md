# Kivo

Kivo is a Firefox-based desktop browser that puts live pages, notes and files on a zoomable canvas. Group related cards into **flows**, switch between workspaces, or bring a single page or flow into an always-on-top **Float** window.

The Library keeps bookmarks, collections and reading lists together. [Optional encrypted sync](docs/sync.md) carries work between devices. Local agents can work in selected flows through an opt-in MCP connection.

**[Beta 1.2](https://kivo-browser.app/download)** · Windows x64 and Apple silicon macOS. New profiles require an invitation code. [Join the waitlist](https://kivo-browser.app/) to request access.

Beta 1.1 users can update in Kivo. If you’re still on Beta 1, quit Kivo and install Beta 1.2 manually over your existing copy to enable automatic updates. On Windows, choose the same installer type as before. Keep your existing profile.

Kivo uses a pinned Firefox revision and does not automatically pick up upstream security fixes. Use a separate profile for testing.

[Changelog](CHANGELOG.md) · [What’s new on the web](https://kivo-browser.app/updates)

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
