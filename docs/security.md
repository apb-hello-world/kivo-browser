# Beta 1 security and privacy review

## Gecko and privileged browser integration

The review covers Preview 53.12 through [Beta 1 RC 2](releases.md#beta-1-rc-2-signed-rehearsal)
on Windows x64 and macOS arm64.

### Release decisions still open

On December 23, 2026 the release owner accepted the
[documented upstream uncertainty](#firefox-162-branch-comparison) for
limited Beta 1 on the RC 2 Gecko pin. The comparison found no unexplained
desktop fix missing from RC 2. Individual attribution remains open for
15 references. Reassess if the pin changes or new upstream evidence appears.

Verify discovery and download through the hosted channel and repeat
the [installation and recovery checks](releases.md#beta-1-rc-2-signed-rehearsal)
on the exact release packages. Repeat the privacy and Mac helper
checks if the packages change.

The December 23 Beta 1 RC 2 rehearsal tested both signed Windows scopes
and the stapled Mac app. After opt-out, both restarts delivered zero
queued usage reports while the deletion control still arrived. The
packaged baseline confirmed the Mac content sandbox was active and
the app and nested browser passed strict signature verification.

The 30-second regular and private-window samples on Windows per-user
and Mac observed only loopback requests marked private. Regular
background service requests continued, including Remote Settings and
component downloads. Only OpenH264 reported a plugin version. These
samples cover the observation windows and the HTTP instrumentation
described below.

### Keeping Gecko current

On December 23, 2026 the newest entry visible on Mozilla's
[Firefox advisory index](https://www.mozilla.org/en-US/security/known-vulnerabilities/firefox/)
was [MFSA 2026-142](https://www.mozilla.org/en-US/security/advisories/mfsa2026-142/).
The upstream commit for its referenced bug 2100554 is an
[ancestor of the December 17 source](https://github.com/mozilla-firefox/firefox/compare/ac3e3233122a3b238a081f4a46ceaba91fde5f3a...d1465cfe71183d702a80ed5c2897b87b83e9f5ba).
We compared the public references in
[MFSA 2026-136](https://www.mozilla.org/en-US/security/advisories/mfsa2026-136/),
[MFSA 2026-139](https://www.mozilla.org/en-US/security/advisories/mfsa2026-139/)
and 2026-142 against the December 17 pin and Firefox 162.0.1
(`ce6adfe35a9021167733ceda961c17a59df8928b`). A repeat against
[162.0.2](https://github.com/mozilla-firefox/firefox/commit/240969af5975604545e2a230c17bcb3868808f45)
and the December 23 revision below yielded identical records. Each history names
112 of 127 Bugzilla references in commit subjects. On the pin, 15 of
those 112 had possible earlier backouts. None of the latest matching
subjects looked like a backout.

Excluding possible backouts, 50 references shared a commit across the two
histories and 60 more shared a Mozilla review ID. These include all 15 with
possible earlier backouts. The latest matching record shared a commit or
review for 101 of the 112. A common review ID can describe different
revisions of the same change.

The comparison also checks each release commit for multi-part changes.
Of 159 release records after excluding potential backouts, nine lacked
a matching commit or review ID. For those nine, the filenames and ordered
added and removed lines in Mozilla's public GitHub patches matched as
follows. The comparison ignores hunk positions and unchanged context.

| Bug | Pin commits in part order | Firefox 162.0.1 commits in part order |
| --- | --- | --- |
| 2059236 | d7ad5edb, fb080cd4, 1e63bc3f | 6f3a254e, 9d1be437, cad6d999 |
| 2081561 | d31d887a, d1647061, 0ddbf5a4, d8a2d544, 2c22d879 | 375506c4, 5fa8a6c6, 20c6425c, 581d4c48, a8e978a4 |
| 2090809 | 03d48d63 | 50d6d477 |

The remaining 15 references across eight CVEs are all in MFSA 2026-136.
The 45,000-commit scans found no additional body-only references. A
separate search of all locally available commit messages (298,646 for
the pin, 300,170 for the candidate and 668,211 for 162.0.2) also found
none. These histories have shallow boundaries. A public Bugzilla query
returned no release status records. A match for another bug in the
same CVE cannot establish coverage. The branch comparison below provides
separate evidence for the release decision.

| CVE-2026 suffix | Unresolved Bugzilla references |
| --- | --- |
| 147061 | 2057123 |
| 147026 | 2060949 |
| 147070 | 2090752 |
| 147048 | 2082180 |
| 147076 | 2090167, 2090169, 2090175, 2090181, 2090194, 2090195, 2090666 |
| 147084 | 2095624, 2095627 |
| 147098 | 2079047 |
| 147102 | 2084079 |

Repeat the [offline comparison](../packaging/check_advisories.py) with
saved advisory HTML and a local history containing both commits.
The tool reads up to 45,000 commits per branch. Shallow clones can
truncate the results.

```sh
python packaging/check_advisories.py PATH_TO_GECKO_HISTORY 240969af5975604545e2a230c17bcb3868808f45 136.html 139.html 142.html
```

Use `--candidate FULL_COMMIT_HASH` to review a proposed pin in the same
history. Check the shallow and limit indicators before interpreting gaps.

### Firefox 162 branch comparison

On December 23 we checked the release changes independently of the bug
numbers in the advisories. Firefox 162.0.2 and the RC 2 pin share the
[November 19 fork](https://github.com/mozilla-firefox/firefox/commit/d5236b1340fb94c6b859ebb56c94e85e8e8015c4).
Both first-parent histories reached that exact commit. There were
10,815 subsequent commits on the candidate path and 297 on the release
path. The two promotion merges kept the first parent's entire tree.

| Release records | Evidence |
| ---: | --- |
| 195 | The original review named by the uplift matches a candidate Differential revision. |
| 3 | Both commits cite the same Differential revision directly. |
| 17 | Titles matched after stripping reviewer or approval suffixes. We compared the changed paths and ordered added and removed lines separately. |
| 2 | Release-specific changes, checked below. |
| 7 | Six Android reversions and one rollback of generated settings and list data. The branches refresh those lists independently. |
| 71 | 46 localization changes, nine version bumps, 13 data refreshes, two merge-day configuration changes and one Android dependency change. |
| 2 | Unchanged promotion merges. |

All 215 paired records shared a bug number. No explicitly recorded
revert targeted a paired candidate commit on the first-parent path.
Of the 17 title matches, 15 had matching patch lines. The two that
differed touched only [Android pairing](https://github.com/mozilla-firefox/firefox/commit/81e3c7d488fab41eac9f07af57bea56ba276125b)
and [Web Audio test expectations](https://github.com/mozilla-firefox/firefox/commit/d3522d212ef8f95e1bf007075d1f0e22318b641c).

- [Bug 2104620](https://github.com/mozilla-firefox/firefox/commit/9ba5dcf09b66afa7b56cf787ff38427295ec7105)
  adds a missing A2UI getter on the release branch. The
  [pinned source](https://github.com/mozilla-firefox/firefox/blob/7126cdcb52a1a16f49217e9fbaab8791fe364406/browser/components/aiwindow/models/aitab/AITab.sys.mjs#L33)
  already defines it.
- [Bug 2106544](https://github.com/mozilla-firefox/firefox/commit/c06afbe8599efd338b84d50ba266d97c67cf251d)
  disables streaming uploads on release. Kivo sets the same
  [default](../packaging/browser_defaults.py). Both packaged baselines
  confirmed that streaming is unavailable and normal binary uploads work.

This comparison found no release-only desktop fix requiring a change to
the pin. It cannot map the 15 references to specific patches, establish
equivalence of every uplift, or exclude regressions on the newer branch.
Revisit those references when Mozilla publishes additional evidence or
when the pin or release comparison changes.

Run the [offline inventory](../packaging/check_gecko_branch.py) against a
history containing both tips. Review title-only matches, reversions,
changed merge trees and unmatched records manually.

```sh
python packaging/check_gecko_branch.py PATH_TO_GECKO_HISTORY 240969af5975604545e2a230c17bcb3868808f45
```

### December 23 engine upgrade

The [Firefox 162.0.2 release notes](https://www.firefox.com/en-US/firefox/162.0.2/releasenotes/)
list four fixes already represented on the December 17 pin by bugs 2104849,
2103866, 1851430 and 2104051. That pin predates the WebRTC and streaming
request fixes. Both [Windows](https://firefox-ci-tc.services.mozilla.com/api/queue/v1/task/dksGu-bYROSiTV9kUDVxHQ)
and [Mac](https://firefox-ci-tc.services.mozilla.com/api/queue/v1/task/BigXyls3Rrqf1nVpVIQEog)
completed Mozilla builds at `7126cdcb52a1a16f49217e9fbaab8791fe364406`,
build ID `20261223161742`, 1,524 commits beyond the original pin. This revision
includes the [WebRTC change](https://github.com/mozilla-firefox/firefox/commit/3fef1bacb74f95ae6ca7e61bcb966ef279b77488)
and [upload handling change](https://github.com/mozilla-firefox/firefox/commit/15e67785fd883ac909a1c4b9ca859716063b9f12).

Both Windows archives matched Mozilla's SHA-512 values. All 28 insertions
across 14 files had unique four-line context on at least one side.
Of 41 Windows signing inputs, 27 changed. No executable or library was
added or removed. All retained their x64 architecture, PE subsystem, DLL
characteristics, certificate presence and sets of imported libraries,
including delay loads. The 14 vendor signatures validated. This checks
file identity and metadata. It does not review machine code.

The Mac image retained 28 Mach-O binaries. Nine changed without changing
their architectures or linked libraries. The Developer ID build verified
29 signatures including the Kivo launcher.

The current shared defaults follow Mozilla's [temporary streaming upload setting](https://github.com/mozilla-firefox/firefox/commit/c06afbe8599efd338b84d50ba266d97c67cf251d).
Both platform baselines confirmed that pages see streaming as unavailable
and that an ordinary binary Fetch body reaches a local server intact.
Keep this fallback pending tests with a webRequest listener on streaming uploads.

### Release procedure

For each release, the release owner should do the following.

1. Check Mozilla's advisories since the previous review and record the
   relevant changes on the selected branch, including subsequent reversions.
   Treat unknown coverage as open. Version numbers alone are insufficient.
2. When changing Gecko, review the source revision, both CI tasks, the
   [download and Mac tree pins](../packaging/check_gecko_inputs.py) and
   Windows signing inventory together. Inspect the original image on a
   read-only mount before deriving the new Mac tree digest.
3. Run the packaged baseline and connection audit, then exercise a signed
   update from the prior version in isolated profiles on each platform.
   Confirm the installed engine and test rollback with a disposable profile.
   Schedule monitoring between releases so urgent fixes can ship separately.

### Inputs and package contents

The reviewed base is [Firefox revision 7126cdcb](https://github.com/mozilla-firefox/firefox/commit/7126cdcb52a1a16f49217e9fbaab8791fe364406),
164.0a1, upstream build ID `20261223161742`, source stamp
`7d0ab767e875f1f8f2d307905cea039bc348491d`. Use the original artifacts to
identify the engine. Kivo writes its own packaging timestamp.

| Platform | Evidence checked |
| --- | --- |
| Windows | The original ZIP and common tests archive matched [Mozilla task dksGu-bYROSiTV9kUDVxHQ](https://firefox-ci-tc.services.mozilla.com/api/queue/v1/task/dksGu-bYROSiTV9kUDVxHQ/artifacts/public/build/target.checksums). The ZIP accounted for 40 entries in the [signing inventory](../packaging/signing-inputs.json) and the tests archive supplied minidumpwriter.exe. All 41 matched before resource changes. Kivo's launcher and MCP executable are separate builds. The local Windows preview is unsigned. |
| Mac | The source DMG matched [Mozilla task BigXyls3Rrqf1nVpVIQEog](https://firefox-ci-tc.services.mozilla.com/api/queue/v1/task/BigXyls3Rrqf1nVpVIQEog/artifacts/public/build/target.checksums). All 99 files in the cached app matched the mounted image. The upstream app failed strict signature verification with “code has no resources but signature indicates they must be present”. The finished Developer ID Kivo app passed deep, strict signature verification. |

The [offline verifier](../packaging/check_gecko_inputs.py) checks the three
original downloads against SHA-512 values reviewed from those tasks.
Run it on the machine holding the originals. For a new revision, review the
exact task, revision, architecture and checksums before changing the pins.
Multiple tasks at the same revision produced different archives.

To repeat the metadata check, for each pinned ID in
`packaging/check_gecko_inputs.py` save these responses from
`https://firefox-ci-tc.services.mozilla.com/api/queue/v1/task/ID`.
The offline checker compares the Git revision, task group, build ID,
source stamp, architecture, completion status and archive digests.

| Path appended to task URL | Filename |
| --- | --- |
| None | `ID.task` |
| `/status` | `ID.status` |
| `/artifacts/public/build/target.json` | `ID.target.json` |
| `/artifacts/public/build/target.checksums` | `ID.target.checksums` |

```sh
python packaging/check_gecko_inputs.py --tasks DIRECTORY
python packaging/check_gecko_inputs.py --windows PATH_TO_TARGET_ZIP PATH_TO_COMMON_TESTS_TAR_ZST
python packaging/check_gecko_hooks.py PATH_TO_TARGET_ZIP REVIEWED_ZIP_SHA512
python3 packaging/check_gecko_inputs.py --mac PATH_TO_TARGET_DMG
python3 packaging/check_gecko_inputs.py --mac-app PATH_TO_ARM_APP
```

The original Mac app and nested browser helper have ad hoc linker signatures
and lack sealed resource manifests. The finished app and helper have sealed
resources and passed strict verification. The [Mac builder](../packaging/mac_build.py)
now checks relative file paths, executable flags and file contents against the
tree measured on the checked image, both before and after copying. This base
contains no symlinks, so unexpected links and special files fail the check.
The original, cached and copied bundles matched. Adding a file to a disposable
copy caused rejection. Extended attributes and ACLs are outside this check.
Signed Windows staging and Mac source collection check the same Git revision.
The checksums tie the downloads to CI metadata. They do not establish a
signed supply chain. See Mozilla's [artifact build guide](https://source.firefox.dev/docs/contributing/build/artifact_builds.html).

For this review, the 73 shared browser assets, hooks manifest and preferences
matched the checkout and Mac inputs after line-ending normalization. Both
packages' omni.ja archives contained the expected assets and insertion text
at 28 sites in 14 Gecko files. This comparison checks for expected additions. It cannot
rule out unrelated changes elsewhere. Windows also patches shell integration
during [staging](../packaging/stage.py).

### Privileged code paths

| Boundary | What the review established |
| --- | --- |
| Startup and private browsing | [Window startup](../src/browser/fly-mode.js) loads packaged chrome scripts. Popup windows skip workspace setup. Private windows skip the persistent storage, attachment, backup, Sync, Library and MCP modules. [Flows](../src/browser/flows.js) checks private state before persistence. |
| Web content and canvas | [CardInputChild](../src/canvas/CardInputChild.sys.mjs) and [CardInputParent](../src/canvas/CardInputParent.sys.mjs) bridge browser frames and the owning window. The parent checks the active document chain and embedding browser before dispatch, including input from subframes. It validates wheel and pan values and limits playback and Peek notifications to the top document. |
| Links and Peek | The Gecko click hook checks the current top-level document and HTTP(S) source and destination for Peek. It retains Gecko's principal and policy parameters. [Peek](../src/browser/peek.js) passes them into tab creation and uses the source container. Popup and external-link routing need separate coverage. |
| Page access and diagnostics | [Page queries](../src/mcp/KivoPage.sys.mjs) check the top document and origin. [Media diagnostics](../src/settings/card-diagnostics.js) check the active browser and document and filter media fields. See [MCP connections](#mcp-connections) for consent and retention. |

Mozilla describes the [process model](https://source.firefox.dev/docs/dom/ipc/process_model.html)
and [window actor lifecycle](https://source.firefox.dev/docs/dom/ipc/jsactors.html).

### Observed behavior

The original [packaged baseline](../tests/gecko_baseline_test.py) passed on
both platforms in disposable profiles. It checks multiprocess mode, Fission,
a remote content principal on a loopback page, CardInput registration,
the updater policy and the private-window service boundary. The effective
content sandbox matched the configured level on Windows (9) and Mac (3).
The levels are platform-specific. Mac also logged an operation denied
while issuing a sandbox extension for plugin-container.app in both headless
and desktop modes. In the desktop test the OS reported an active sandbox
for the loopback page's content process using the same status query as
[Gecko](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/security/sandbox/mac/Sandbox.mm#L917).
That check does not establish individual filesystem restrictions.

The default and effective preferences agreed with no user overrides for
extension signature requirements, Safe Browsing phishing, malware and
download checks, active mixed content blocking, disabled health report
uploads, disabled data submission and disabled Firefox automatic/background
updates. Marionette normally overrides some of these settings. The test
turns off those overrides. This measures configuration, not network activity
or end-to-end enforcement.

The [popup flow](../tests/popup_login_test.py) passed on both platforms.
Windows also passed [download and container routing](../tests/download_menu_test.py)
and [private workspace isolation and recovery](../tests/storage_test.py).
These were local functional checks using temporary profiles.

### Background network comparison

The [connection sampler](../tests/gecko_network_audit.py) observed requests
for Firefox's [separate usage ping](https://support.mozilla.org/en-US/kb/usage-ping-settings)
on both platforms even with health reports and general data submission off.
The observer saw attempts. It did not confirm delivery or examine payloads.
The [packaged defaults](../packaging/browser_defaults.py) now also disable
`datareporting.usage.uploadEnabled`, Firefox Home telemetry, sponsored content,
stories, top sites, weather and widgets. These are defaults, so explicit
profile choices take precedence. Firefox Focus and Palette users may see
fewer Home sections. Kivo's own shortcuts are independent.

One fresh profile per configuration loaded a loopback page, idled for 30
seconds, then opened the same page in a private window for 30 seconds.
Each run required a successful local response with the expected private or
regular context. Windows used a temporary runtime copy with the new packaged
preferences. Mac used the signed 53.12 app with equivalent test profile
preferences. The later readiness rehearsal below used packaged defaults.

| Observation | Windows 53.12 | Windows revised | Mac 53.12 | Mac revised |
| --- | ---: | ---: | ---: | ---: |
| Usage-reporting request attempts | 3 | 0 | 2 | 0 |
| Responses from the Merino image and Pocket image hosts | 36 | 0 | 37 | 0 |
| Distinct names in DNS and HTTP connection snapshots, excluding loopback | 65 | 16 | 66 | 17 |
| Nonlocal HTTP requests marked private | 0 | 0 | 0 | 0 |

The sampler registers after automation connects. It can miss early startup,
shutdown, non-HTTP traffic and requests outside Gecko. The harness activates a
disposable profile and skips first-run UI. A DNS entry may be speculative.
Counts include retries and vary between runs. Regular background activity
continued while the private window was open. These results cannot establish
that all background traffic is necessary or that no other telemetry exists.

### Startup service follow-up

The table above predates the separate weather widget change. An earlier
observer in a disposable Windows runtime classified service requests by
known endpoints and provider names. It only emitted fixed labels, request
counts and built-in module names. No diagnostic hook ships in the browser.

- Merino requested geolocation and weather suggestions with no search text.
  Hiding the widget panel and switching off address bar weather independently
  still left requests. The reviewed [WeatherFeed](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/browser/extensions/newtab/lib/WeatherFeed.sys.mjs#L106)
  reads its own widget preference. Turning that off by default removed
  those requests in the follow-up samples. The address bar setting is unchanged.
- Mozilla's [country lookup](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/toolkit/modules/Region.sys.mjs#L378)
  remains enabled for regional defaults. Windows made a GET to the country
  endpoint. The network scan preference was off in the upstream defaults.
- In the follow-up samples the Google component service queries matched
  Gecko's Widevine component ID. The [Gecko plugin manager](https://github.com/mozilla-firefox/firefox/blob/d1465cfe71183d702a80ed5c2897b87b83e9f5ba/toolkit/modules/GMPInstallManager.sys.mjs#L61)
  requests a one-byte range to resolve the download URL. Two 32-second
  intervals on each platform recorded a redirected check at `dl.google.com`
  on Windows and `edgedl.me.gvt1.com` on Mac. The Mac sample also saw a
  separate request to the same target. The test compares request origins
  and targets in memory and reports fixed labels. Earlier samples lack
  that evidence. These observations establish neither installation nor
  playback.
- Remote Settings, signature downloads, connectivity checks, push, add-on
  services and Safe Browsing remain enabled. See Mozilla's
  [automatic connections guide](https://support.mozilla.org/en-US/kb/how-stop-firefox-making-automatic-connections).

With the additional widget setting, the same two 30-second intervals
showed 16 distinct nonlocal cache names on each platform. Neither sample
contained Merino, usage-reporting attempts or external HTTP requests marked
private. The revised Windows defaults passed the packaged baseline. Mac
used equivalent profile preferences on the existing signed app.

### Packaged readiness sample

The [local release rehearsal](releases.md#local-readiness-rehearsal) repeated
the two 30-second intervals on the new Windows runtime and Developer ID
Mac app with the revised defaults baked in. Both returned the local page
in regular and private contexts. Windows had 15 distinct non-loopback
cache names and Mac had 16. Neither sample recorded requests to the
incoming telemetry host, a Merino cache name or external HTTP events
marked private. The same sampling limits apply. These counts do not
cover a signed Beta installation's update checks or the full session.

A December 23 repeat on the unsigned Windows stage with streaming uploads
disabled passed the binary upload, beta gate and page input tests. Over
30 seconds of regular idle and 30 seconds with a private window open,
only the loopback fixture generated requests marked private. Regular
background services remained active. Only OpenH264 reported a plugin
version. No usage ping or Widevine download was observed in this sample.

### Signed candidate observations

Both signed runtimes completed 120 seconds of regular idle and another
120 seconds with a private window open. Each delivered both loopback
controls. Windows had 16 nonlocal cache names and Mac had 17. Neither
recorded external HTTP events marked private, incoming telemetry events
or Merino cache names. Background browser services still connected.

The [lifecycle sample](../tests/gecko_lifecycle_audit.py) covered the real
activation dialog with simulated redemption, Skip tour, 25 seconds of
idle time and a second launch. No fresh candidate run recorded a usage
request. No new events appeared between the final sample and quit-granted.
This excludes late shutdown, native launchers and early startup.

On Windows a profile from build `20261222232130` made three usage request
attempts on the old build and one after upgrade. A separate disposable
profile used Gecko's test-only localhost collector. It returned 503 on
the old build and 200 on the candidate. The old build left one pending
report. Despite usage reporting being disabled without a user override,
the collector received one usage report on upgrade. The queue emptied and
another restart sent none. The external sample cannot confirm delivery
to Mozilla. A Mac upgrade from revised defaults showed no such attempt.
In a separate Mac fixture, explicitly switching reporting from enabled
to disabled reproduced the same loopback sequence of three attempts, one
retry and then zero.

After that rehearsal, [KivoUsage](../src/platform/KivoUsage.sys.mjs) began
checking the effective usage preference at HTTP request opening, including
retries. It cancels usage-reporting POSTs to the Mozilla collector when
disabled. Deletion requests pass through. Gecko retains ownership of its
queue. The [loopback regression](../tests/gecko_usage_test.py) received
three usage requests, zero and zero on Windows and Mac. Deletion controls
still arrived. A separate upgrade from Windows build `20261222232130`
with unmodified usage defaults also recorded three, zero and zero. The
single pending file was gone after the upgrade. These results cover the
tested HTTP path. Repeat them when changing Gecko or collector routing.

For a controlled reproduction use a fresh profile, an ephemeral loopback
HTTP receiver and Gecko's `telemetry.fog.test.localhost_port` set to that
port. Record counts by ping family only. Allow usage on the first launch
and return 503. Close the browser, disable usage and return 200 for two
subsequent launches. Verify the effective preference on each launch and
count the pending files after shutdown. Keep the collector local throughout.

The original hash-checked Mozilla Mac app and Kivo both rendered the
local test page while logging a denied sandbox extension for
`plugin-container.app`. The notarized app also logged the warning.
The [baseline](../tests/gecko_baseline_test.py) now queries the OS for
the actual page process. macOS confirmed sandbox membership and Gecko
reported level 3. See the [upstream report](https://bugzilla.mozilla.org/show_bug.cgi?id=2072342).
Track the warning upstream. Its presence alone does not fail this check
when the stock comparison reproduces it and the signed build passes both
content launch and OS sandbox checks. Block release for missing sandbox
membership, failed content launch or an unexplained change from the stock
baseline. No sandbox policy or entitlement was relaxed.

### Follow-up on component downloads and process activity

The [shared defaults](../packaging/browser_defaults.py) disable both
Widevine plugins, their Chromium checks and their visibility to add-on
updates in the beta. Keeping visibility enabled left an unattributed
Google delivery request in one Windows run. The final Windows and Mac
samples each covered 60 seconds of regular browsing and 60 seconds with
a private window open. Both recorded OpenH264 as the only media plugin
with a version. Neither observed the Google component check or delivery
hosts, an incoming telemetry request, or a nonlocal HTTP request marked
private. Both recorded the regular and private loopback controls.

Keep Remote Settings, signature verification, OpenH264, Safe Browsing,
connectivity checks and add-on updates enabled. The Mac sample included
Safe Browsing at Google. Changing a default does not remove previously
installed files or override explicit preferences.

In a second experiment the lifecycle test independently polled TCP
sockets belonging to the test process and its observed children. It
included first launch with simulated activation, 20 seconds idle, quit
and restart. The figures are counts of distinct non-loopback connections
first seen in each phase.

| Platform and launch | Before HTTP observer | Observer active | After quit marker |
| --- | ---: | ---: | ---: |
| Windows first launch | 11 | 1 | 0 |
| Windows restart | 11 | 0 | 0 |
| Mac first launch | 13 | 6 | 0 |
| Mac restart | 11 | 0 | 0 |

Early addresses matched cached names for push, signature delivery or
shared hosts. DNS cannot distinguish services on a shared address.
The shutdown window contained only one to four polls. Short connections,
UDP, detached helpers and traffic after the parent exits can escape this
sample. Connection counts cannot establish what data a service received.

### Canvas, Float and local files

The revised [canvas input handler](../src/canvas/live-cards.js) binds a
pan to its initiating window global and stops tracking when the document
or browser leaves the canvas. Image drags carry a reference to their
own frame. [Image import](../src/canvas/files.js) rechecks the source
document, tab and workspace after asynchronous image conversion.

The [frame test](../tests/card_input_test.py) used real pointer actions on
a local page with an embedded document, navigated the tab and verified
that the old documents no longer mapped to the browser. Windows tests
also exercised live card panning, image drag and context menu import,
generated media and PDF previews, Float workspace, container handoff
and return, downloads and Peek. The image drag fixture uses a test-only
helper. The temporary packaged copy included that helper for the test.

Managed attachment reads use the recorded length plus one byte as the
read limit, reject inconsistent lengths and verify SHA-256 before returning
bytes. This applies to the byte-reading path. Streaming media and the
separate remote PDF viewer use different paths. An explicit native file
drop can offer a local web card. An in-memory HTML attachment lacks an
original local path.

## Sync and local storage

This pass used a temporary copy of the Windows Preview 53.12 runtime with
the revised browser scripts, disposable profiles and local test vaults.
The test results apply to the client. The Cloud service and signed builds
need separate checks.

### What stays on the device

- [KivoStore](../src/platform/KivoStore.sys.mjs) stores the current workspace
  and Sync checkpoint in SQLite. Local snapshots, managed files and note
  revisions also live in the profile. Anyone with access to those files
  may be able to read them. Deleting a card can leave copies in Trash,
  retained snapshots and earlier exports.
- [Sync](../src/sync/kivo-sync.js) skips recovered workspaces when building
  shared workspace records. [Note history](../src/sync/NoteHistory.sys.mjs)
  has a separate eligibility check. The [recovery test](../tests/files_test.py)
  imported a note and files, created a revision, then connected another
  profile. The recovered IDs stayed out of the checkpoint, the vault
  contained no attachment objects and the peer received no recovered
  notes or revisions. Separately accepting a Library restore can add
  bookmarks to an actively synced Library.
- **Pause and lock** stops the active session. A remembered device can
  retain a wrapped key. **Disconnect storage** runs the saved-key removal
  path and clears the checkpoint. Local workspace data and the vault
  remain. The [key storage test](../tests/sync_access_test.py) checks
  automatic unlock, a pause across restarts and removal of both the
  wrapped key preference and the test secret from the Windows key store.
  Repeat the checks on macOS and on signed release candidates.

### Backup and recovery boundaries

[Portable backups](../src/sync/kivo-backup.js) now bound workspace reads
before decryption, validate the workspace with the same checks as Sync,
and check every attachment descriptor before deduplication. The 128 MiB
workspace limit includes the Library. File contents have a separate
128 MiB limit per attachment. The format is unchanged. Older exports
over the workspace limit require a separate recovery plan.

For multiple files, Kivo first reads and verifies each record, then reads
it again for import. This costs a second pass over the attachments and
avoids keeping plaintext scratch files. The test covers a damaged last
record, cancellation and a failed export over an existing backup.
An interruption during the write pass or a subsequent database failure
can still leave verified files in the profile. File writes and SQLite
recovery are separate operations.

| Check | Evidence |
| --- | --- |
| Profile isolation and rollback | [Storage](../tests/storage_test.py) exercises private windows, snapshot rotation, wrong passwords and an interrupted SQLite restore. |
| Folder Sync | [Two profiles](../tests/sync_test.py) check attachment lengths, note history, merge and damaged replicas. [Concurrent writes](../tests/sync_race_test.py) include a disconnected folder and a retry. |
| Navigation and settings | [Continuity](../tests/sync_continuity_test.py) checks device-specific visits and filtered destinations. [Options](../tests/sync_options_test.py) exercises preference sharing. |
| Vault copies | [Backup rotation](../tests/vault_backup_test.py) checks retention, failed destinations and separate restores. [Device trust](../tests/sync_trust_test.py) exercises re-pairing and recovery in a fresh profile after key rotation. |

## Kivo Cloud

This pass used the Cloud 49.3 working tree, a loopback HTTP server, temporary
SQLite databases and a copy of the Windows Preview 53.12 runtime with the
revised scripts. The [browser tests](../tests/cloud_accounts_test.py) map a
fixture HTTPS origin to loopback. They exercise real Kivo windows and the
local account service. The production proxy, TLS and NAS were outside this run.

### Accounts and access

- The browser completed first-owner setup, signed in a second profile,
  linked an existing vault and restored a file in a fresh profile. Independent
  accounts kept their own data. Sign-out stopped remote access and left
  local files intact.
- Tests exercised invitation cancellation, storage limits, owner protection,
  promotion, demotion, suspension and reactivation. A device manager's
  permissions are scoped to their account. The signed-in server owner can
  request an immediate backup. Changing the schedule and approving an
  update require a fresh password confirmation and any enabled second factor.
- Authenticator enrollment, recovery-code use and replacement, password
  reset and remote sign-out passed. Each test profile cleans up the OS
  key-store entries referenced by its own test preferences.

### Server data and retention

The service stores encrypted vault objects and account records. Operators
can see usernames, device labels, last activity, object names and sizes.
The security history retains up to 50 events per account. The local HTTP
tests check cache controls, invitation page headers and access checks on
conditional inventory requests, including after revocation.

The backup worker now removes account and device invitations, owner claims,
pending authenticator setups, sign-in challenges and two-factor recovery
code verifiers from the temporary SQLite copy before encrypting a
`.kcb` archive. It uses SQLite's [rollback journal](https://www.sqlite.org/wal.html)
and [secure deletion](https://www.sqlite.org/pragma.html#pragma_secure_delete)
on that copy. These changes leave the live database and manual local
snapshots untouched. They do not erase historical copies or guarantee
forensic erasure.

Active device records remain in encrypted backups. Restore revokes them
and clears pending access, update approvals and scheduling state. A restore
also returns account passwords and roles to the archive date. Review changes
since the archive before reconnecting clients. Keep the backup key separate
from the archives and regenerate two-factor recovery codes after recovery.

### Update and recovery checks

Run `test_cloud.py`, `test_factors.py`, `test_backups.py` and
`test_release_feed.py` from the Cloud checkout with the documented
dependencies. The tests used generated credentials, local fixtures and
temporary signing keys. They checked new and legacy archive recovery,
wrong keys, interrupted backups, retention and restored authenticator access.
The updater requires a fresh verified backup for the approved release.
Tests covered a disabled worker configuration after approval, timeout,
an unchanged backup, a mismatched release and repeated polling.

The browser test simulated a rollback status. The release feed test used
local assets. Before release, repeat a real image switch and rollback
on the isolated Linux deployment, restore a new archive from the NAS into
an empty directory and repeat account checks on the signed Mac client.

## MCP connections

On Windows, the [browser startup code](../src/browser/fly-mode.js) loads the
MCP bridge only in regular browsing windows. A new profile has no connections. Creating
one starts with the Viewer preset and requires choosing flows or explicitly
sharing the whole workspace, including future flows.

### What an agent can see

- Viewer includes names, card titles, HTTP(S) origins, note and file
  metadata, positions and connections within the shared scope. Titles can
  identify private documents or accounts. Website approval is separate
  from this metadata access. Block a site to hide its cards as well.
- [Flow counts](../src/mcp/mcp-tools.js) use the same cards as the listing.
  They exclude blocked sites, temporary Peek cards and closing tabs.
- Reading notes, files or pages requires additional permissions. Page
  access can include signed-in content. [Page text and selections](../src/mcp/KivoPage.sys.mjs)
  use the same visibility and editable-field exclusions. This filter cannot
  identify sensitive information presented as ordinary page text.

### Consent and retention

The [website rules](../src/mcp/mcp-sites.js) support both per-connection
and profile-wide blocks. A new global block cancels matching prompts
and ends session approvals for that site. Removing the block can
reactivate an explicit permanent approval.

Kivo keeps the approval prompt open until the user decides or the request
ends. The connection answers pings while further tool calls wait. A client
may impose its own timeout or cancel a request. Disconnecting, pausing or
revoking the connection dismisses pending requests. A canceled edit must
be requested again. Kivo releases the form snapshot when review ends.

In each window the MCP button counts pending decisions. Different connections
queue in order of arrival. Each connection processes one tool call at a time.
Approving or canceling one request leaves other connections' requests untouched.

With interaction permission, a client can request an edit to the current
card or a background card. The
[form tools](../src/mcp/mcp-pages.js) let a client propose up to 16 changes
in one review with `fill_form`. The prompt shows the site, card selection
state, available field labels and proposed changes. A new inspection,
navigation, change in selection of the target card or edit to a requested
field can invalidate the request. Page-provided labels are untrusted.

**Allow once** covers the displayed changes. **Allow edits on this page**
also permits subsequent routine edits, including native checkboxes, radio
buttons and dropdowns, across forms in that document on the same card.
This works for clients that send one request per field. Only one page
per connection can have this permission. Use **MCP → Stop page edits**
to end it. Navigation, reload, closing the card, blocking the site,
pausing or disconnecting the client also end access. Website rules
still apply. Kivo does not store this permission on disk.

**Allow routine actions on this site for this session** applies to the
exact origin (scheme, host and port) across shared cards on this connection.
It covers page reads, ordinary field edits, recognized navigation controls,
and routine background browsing, including opening cards. It survives
reloads and steps on the same site. It cannot enable a disabled tool.
With default settings, website access alone does not grant this permission.
Use **MCP → Stop site
actions** to revoke it and any page grant there. Blocking the site, pausing
or disconnecting the client also clears it. The grant is held in memory.

**Approve routine web actions automatically** is a separate, persistent
opt-in per connection. It covers the same routine actions even when a tool
would normally ask. It works on explicitly approved origins such as
`https://example.com`. A bare host or wildcard alone does not enable it
in the two restricted website modes. **Always allow site access** adds an
exact origin. **All websites except blocked** extends automation to allowed
public sites, including signed-in pages. Prefer an explicit list of origins
and a dedicated flow. Sites can save changes as the agent types.

Use **MCP → Ask this session** to suspend automatic approvals and clear
existing page and routine site grants until you resume or reconnect. Normal
tool permissions still apply. Turn the setting off under **Edit** to disable
it across reconnects. Blocks and denied tools always take precedence.
Screenshots, form submissions and flagged controls still require review.

Kivo checks control labels, legends, identifiers, descriptions and selected
option text for signs of a commitment. These include declarations,
purchases, account changes and destructive actions. Required checkboxes and unclear
choices also get extra review. Clients should supply `reviewReason` on
an individual edit or each relevant `fill_form` entry when they identify
a consequence. This adds review even when the browser finds no keyword.
Kivo displays agent explanations separately from the page wording.

Each flagged change needs its own check in a single one-time prompt.
Neither a page nor a site grant can approve it. Denying the prompt or changing a reviewed
statement cancels the batch. Review the actual site before proceeding.
The English-language checks are heuristic. Other languages, misleading
labels and script-driven actions can escape detection.

A routine site grant can cover disclosures and recognized navigation
buttons such as Next step. Unknown buttons and custom widgets such as an
ARIA switch require individual click approval. Clients can also request native checkbox and
radio changes with `click_element`. These follow the field editing rules.
Kivo activates changed checkboxes and radio buttons with a native click.
A site can reject the click or replace another control while a batch runs.
If that happens, inspect the current form before retrying. Some edits may
already have taken effect.

The [page actor](../src/mcp/KivoPage.sys.mjs) excludes password and file
inputs and checks field metadata for payment and authentication hints.
These checks cannot reliably identify every sensitive field. Never give
an agent a password, verification code or payment details. The actor
compares field state locally during review. Inspection omits typed values.
Standard submit buttons require a separate `submit_form` review and a
same-origin destination. Site scripts can still save changes or send
data immediately after an edit or button click. Only approve actions
whose effects you understand.

The [connection settings](../src/mcp/mcp.js) keep up to 60 activity entries
in a local profile preference. Entries contain the time, connection name,
tool or event name and status. Revocation disconnects the client and removes
the browser's saved grant and Windows key. Use **Clear activity** to remove
the profile history separately. Neither action removes copies of data or
setup tokens already stored by a client.

### Temporary MCP cards

The dotted section groups background cards by flow and client session in
the sidebar. The cards still follow normal history, recovery and workspace
sync rules. Only the grouping and cleanup rights are local and temporary.
Selecting a card or choosing **Keep all** removes it from the section.
Kivo leaves cards open on disconnect. On browser restart restored cards
are ordinary cards.

**Close untouched MCP cards from this session** defaults to Deny. This
separate permission exposes `close_temporary_card` even for background-only
connections. The agent has to request each close. Kivo checks the live
session, flow and card again at execution. Selected, kept, pinned, moved,
grouped or linked cards and cards with MCP control interactions are protected.
The usual browser unload checks apply. A new session cannot inherit cleanup
rights. The broader **Close cards** permission remains independent.

### Desktop approval inbox and future phone approvals

Privileged window code can listen for `KivoMCPApprovalsChanged` and read
`CardFlows.mcp.pendingApprovals()`. Each version 1 summary has a random
request ID, creation time, connection name, tool and request kind.
The desktop keeps field previews, permission grants and the ability to
resolve the request local. There is no approval tool available to agents.

Phone approvals are planned. A shared sync provider could relay encrypted
requests between explicitly paired devices. Joining a workspace alone
should never grant approval rights. Keep notifications generic. Show the
agent, site and exact action after unlocking, and bind a one-time decision
to that request, desktop session and reviewed content. The desktop should
discard expired, duplicate or revoked replies and recheck the live page.
The first valid decision on either device should dismiss both prompts.

### Windows checks

All three checks passed on the local Beta 1.3 Windows build.
To repeat them, set `KIVO_TEST_STAGE`
to the directory containing `runtime/Kivo.exe` and leave `KIVO_TEST_CODEX`
unset. The checks use disposable profiles and test grants.

- [MCP integration](../tests/mcp_test.py) exercises a loopback page, scoped
  listings, selected text, screenshot consent, a seven-field approval,
  page access and revocation, custom widgets, cancellation after manual
  edits, separate submission review, activity menu behavior, redirects,
  site decisions, automatic approvals, competing clients, temporary card
  cleanup, pause, revocation, Windows key removal and activity clearing.
  Set `KIVO_TEST_LONG_APPROVAL=1` to keep a form review pending for 48
  seconds before accepting it.
- [Reconnect](../tests/mcp_reconnect_test.py) uses the plugin transport with
  a temporary connection file and a copy of the staged bridge. It checks
  cancellation during a permission change, restart and revocation.
- [Gecko baseline](../tests/gecko_baseline_test.py) checks that a private
  window omits MCP and other persistent workspace services.

Repeat on the signed Windows release candidate. The local tests do not
cover third-party client storage or the installed plugin discovery process.

## Website and beta access

The private website checkout contains the waitlist Worker, dashboard,
registration and removal pages. The browser contains the
[activation gate](../src/settings/onboarding.js). The reviewed changes
were tested locally. Production rollout and signed client checks remain open.

### Access and data handling

- Joining the waitlist records an email address and request time. Repeat
  requests for the same normalized address preserve its position. Invitations
  require an administrator action. The dashboard shows addresses and status
  dates and omits activation hashes.
- The email sign-in path uses a configured operator address, ten-minute
  verification codes and one eight-hour session. Signing in again replaces
  the prior session. The browser cookie is host-only, Secure, HttpOnly and
  SameSite Strict. If Cloudflare Access is configured, email login is disabled.
- A public code request returns a generic response. The Worker finishes
  eligible mail requests with [waitUntil](https://developers.cloudflare.com/workers/runtime-apis/context/#waituntil).
  A send failure removes that pending code and logs a generic error. Submission
  does not confirm delivery. The local [email binding](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
  restricts the sender to the public beta mailbox.
- A [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)
  consumes a verification code together with session creation or waitlist
  removal. Verified removal deletes the entry and invalidates an unused invite.
  Profiles that already activated keep working offline.
- The Worker limits JSON bodies to 1,024 bytes while reading the stream.
  Website forms require a matching origin. Browser activation uses its own
  endpoint and sends only the invitation code and a random profile ID in the
  POST body. It omits cookies and referrer information and rejects redirects.
- A seven-day invitation works for one profile. The same ID can retry before
  expiry if the response is lost. The browser deletes the ID after confirmation
  and cleans up older activated profiles. The Worker keeps hashes for retry.
  Daily cleanup removes expired hashes, verification codes and sessions.
  Request and status history remains until removal. The beta gate assumes
  cooperative use of the distributed browser. Existing profiles remain exempt.

### Evidence and remaining checks

Six website tests passed with synthetic addresses. They included failed
delivery, revocation, duplicate requests, session replacement, code expiry,
an interrupted removal transaction, streamed input and scheduled cleanup.
An isolated workerd run with local D1 and simulated email exercised sign-in,
invitation, redemption, retry, cleanup and removal. The static build and
Wrangler dry run passed. A read-only Cloudflare check showed sending enabled
for the domain.

The [activation test](../tests/beta_gate_test.py) passed in a temporary
Windows Preview 53.12 runtime with the updated browser code and simulated
responses. It checked restart, invalid codes, throttling, interrupted retry,
identifier cleanup, onboarding order, offline return and existing profiles.

Before inviting testers, confirm the download destination in the email,
repeat the full flow with a controlled inbox on signed Windows and Mac
builds, and verify the first production cleanup run. Review real signup volume
and rate limiting. The optional Cloudflare Access sign-in path still needs a
configured end-to-end test if enabled.

## Installer and update distribution

The beta uses public GitHub prereleases. The invitation grants access to a
new profile. Its download link points to `/download` without an email, code
or profile ID. Opening the link cannot redeem the invitation. The website
build reads a reviewed catalog, and the production Worker pauses new sends
when that catalog is empty. Deploy the page and Worker together.

### Release checks

- The [coordinator](../packaging/release.py) checks the release tag against
  the installed release and changelog, requires a clean checkout matching
  upstream main for upload, and checks that GitHub immutability is enabled.
  It verifies signed packages before uploading to a draft, then checks the
  draft commit, asset list, upload states and [GitHub asset digests](https://docs.github.com/en/rest/releases/assets).
  Inspect the draft before publishing. Published files and tags are covered
  by [GitHub's immutable release rules](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/immutable-releases).
- The [package verifier](../packaging/verify_release.mjs) uses the browser
  verifier and [reviewed public key](../packaging/update-public.txt). The
  signing script checks the key against the Windows key store. Review any
  key change separately. Installed clients expect the original public key.
- Website imports require a published immutable beta tag, fixed asset names,
  uploaded pairs and a verified signed manifest for each included platform.
  The import compares the signed size and hash to GitHub metadata. It does
  not download the installer. Independently fetch and check the actual
  downloads before inviting anyone. The tag and notes are release metadata.
  The signature covers format, scope, channel, build, size and SHA-256.

### Install and restart

The [updater](../src/platform/KivoUpdate.sys.mjs) selects the requested
platform and channel, requires immutable beta releases, and bounds the
manifest to 512 bytes and package to 1 GiB. It verifies a newer signed
build before downloading and checks the complete file before staging.

On Windows, packaging checks the Gecko inventory, runtime signatures,
launcher, embedded uninstaller and final installer. The [launcher](../packaging/update.h)
rechecks the signed manifest, resolved installer path and digest while
holding the file open. All-users installs request elevation. The launcher
checks the resulting configuration before clearing the queue. The
[installer](../packaging/setup.nsi) attempts to restore the previous
runtime on a failed swap and removes that copy on success.

On Apple silicon, [notarization](../packaging/mac_notary.py) checks Apple's
acceptance and submission digest, staples the ticket and checks the
extracted distribution. The updater checks the extracted build and
configuration. The [launcher](../packaging/mac_launcher.m) checks ownership,
signature, identifier, signing team for Developer ID builds, channel and
key before an atomic swap. Local development bundles lack a channel file
and use a manual queue. The swap leaves the previous bundle in the queue.
Neither platform automatically undoes a successful installation that later
fails to launch. Recover with a reviewed, higher signed build.

### Evidence and remaining release gates

GitHub reported immutability enabled and no published browser releases at
review time. All three beta configurations matched the reviewed public key.
The [release tests](../tests/release_test.mjs) use synthetic packages and a
temporary key. They cover channel and platform selection, Mac queue
compatibility, manifest verification, changed bytes, incomplete pairs and
mutable releases.

Both Windows installer variants compiled with a placeholder payload. The
[Windows runtime test](../tests/update_test.py) ran in a disposable copy
with local fixtures. It checked signature, replay, scope, streamed manifest
limits, invalid packages and cleanup after incomplete or oversized transfers.
The Mac launcher passed a native syntax check. Its channel comparison ran
on Apple silicon with synthetic configurations for local, missing, matching
and mismatched updates. Eight website tests passed. A local Worker with
simulated mail exercised invitation, download page access and redemption.
The Worker deployment dry run passed. The [file replacement rehearsal](../tests/installer_files_test.py)
subsequently found that a failed Windows update could restore the old
runtime and leave unpacked files behind. The [installer](../packaging/install_files.nsh)
now uses the package inventory to clean the failed attempt after attempting
restoration. The two simulated failures left the prior files intact.

Before opening invitations, complete the [beta rehearsal](releases.md#beta-distribution).
Keep signed install, restart, recovery, public download and inbox results
separate from local test results.
