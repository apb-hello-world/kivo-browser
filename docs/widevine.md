# Widevine for Kivo desktop

Kivo uses Firefox's media stack. Gecko downloads the Widevine content decryption
module (CDM) separately from the browser installer. Playing a protected test
stream confirms that playback worked for that stream. It does not establish
Kivo's distribution rights or whether another service will accept the browser.

## Two questions to resolve before release

1. **What agreement covers Kivo?** Start with [Google's Widevine inquiry form](https://support.google.com/widevine/troubleshooter/6027072).
   Choose integration, Device or OEM partner, then Desktop browser. Describe
   the existing download path and ask for written guidance covering official
   builds, updates and open-source redistribution. [Google's overview](https://developers.google.com/widevine/drm/overview)
   requires an agreement and says Google charges no fee to use Widevine.
   If direct access to partner repositories is needed, [Google's access instructions](https://developers.google.com/widevine/access)
   require a Google account tied to an individual company email address and a
   Widevine Master License Agreement. Technical review may also be required.
2. **How can official builds obtain Verified Media Path (VMP) signing?**
   Ask [Castlabs about desktop VMP](https://castlabs.com/security/widevine-certification/)
   in parallel. It lists Firefox among supported frameworks and offers compliance
   review and signing for Windows and macOS. Google also [lists Castlabs as a third-party lab](https://www.widevine.com/solutions/widevine-3pl)
   for device work. Confirm the scope of the desktop service separately, including
   whether a direct Google agreement is still required. Get a quote and timeline
   before budgeting. Google's fee policy does not price third-party work.

## Release engineering questions

- Confirm eligibility for Windows x64 and macOS arm64. Ask separately about Linux.
- Confirm which binaries and release channels need review, who signs each build,
  what leaves the build system, and which changes trigger a new review.
- Ask where VMP signing belongs relative to Windows code signing, Mac Developer ID
  signing, notarization, packaging and the signed updater manifest. Keep private
  keys with their existing custodians.
- Before claiming compatibility, validate clean installation and upgrade on both
  platforms, then test sustained playback, track changes, seeking and pause/resume
  with each target service. A successful HTTP response alone cannot establish
  whether the player received usable keys.

## Draft inquiry

**Subject — Widevine licensing and desktop VMP review for Kivo Browser**

Hello,

We develop [Kivo](https://kivo-browser.app/), an [open-source Firefox-based
desktop browser](https://github.com/apb-hello-world/kivo-browser) preparing for
public beta on Windows x64 and macOS arm64. The browser uses Gecko's existing
CDM download and update mechanism. We do not bundle the CDM or operate a
streaming service.

Could you confirm the licensing route for this configuration and the process
for obtaining desktop VMP review and signing? We would like to understand the
terms for official releases and source forks, the required build artifacts,
the signing sequence for automated updates, and when re-review is required.
Please also advise on eligibility, expected turnaround, one-time and ongoing
fees, and whether we should work directly with Google or through a provider.

Thank you.
