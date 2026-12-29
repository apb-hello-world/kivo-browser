"""Check the packaged Gecko defaults and the normal web-to-chrome boundary."""
import json
import os
import sys
import tempfile
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from storage_test import browser, demo, wait


class Page(BaseHTTPRequestHandler):
    html = b"<!doctype html><title>Kivo baseline</title>"

    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(self.html)))
        self.end_headers()
        self.wfile.write(self.html)

    def log_message(self, *args):
        pass


class UploadPage(Page):
    """Exercise ordinary binary Fetch bodies with streaming disabled."""

    html = b"""<!doctype html><title>Checking uploads</title><script>
          async function testUpload() {
            if ("duplex" in Request.prototype) throw Error("Streaming advertised");
            const body = new Blob([new Uint8Array([0, 75, 255, 10])]);
            const result = await fetch("/upload", {method: "POST", body});
            if (result.status !== 204) throw Error("Incorrect upload");
            document.title = "Kivo baseline";
          }
          testUpload().catch(error => document.title = error.message);
        </script>"""

    def do_POST(self):
        if (self.path != "/upload" or self.headers.get("Content-Length") != "4"
                or self.rfile.read(4) != bytes([0, 75, 255, 10])):
            self.send_error(400)
            return
        self.send_response(204)
        self.end_headers()


EXPECTED = {
    "dom.fetch.streaming_upload": False,
    "xpinstall.signatures.required": True,
    "browser.safebrowsing.phishing.enabled": True,
    "browser.safebrowsing.malware.enabled": True,
    "browser.safebrowsing.downloads.enabled": True,
    "security.mixed_content.block_active_content": True,
    "datareporting.healthreport.uploadEnabled": False,
    "datareporting.usage.uploadEnabled": False,
    "media.gmp-widevinecdm.visible": False,
    "media.gmp-widevinecdm.enabled": False,
    "media.gmp-widevinecdm.allow-chromium-update": False,
    "media.gmp-widevinecdm-l1.visible": False,
    "media.gmp-widevinecdm-l1.enabled": False,
    "media.gmp-widevinecdm-l1.allow-chromium-update": False,
    "datareporting.policy.dataSubmissionEnabled": False,
    "browser.newtabpage.activity-stream.feeds.section.topstories": False,
    "browser.newtabpage.activity-stream.feeds.topsites": False,
    "browser.newtabpage.activity-stream.showSponsored": False,
    "browser.newtabpage.activity-stream.showSponsoredTopSites": False,
    "browser.newtabpage.activity-stream.showWeather": False,
    "browser.newtabpage.activity-stream.widgets.enabled": False,
    "browser.newtabpage.activity-stream.widgets.weather.enabled": False,
    "browser.newtabpage.activity-stream.telemetry": False,
    "browser.newtabpage.activity-stream.telemetry.privatePing.enabled": False,
    "app.update.auto": False,
    "app.update.background.enabled": False,
}


def check_mac_content_sandbox(pid):
    # Mirror Gecko's sandbox_check(pid, NULL, 0) membership query. This
    # distinguishes an active OS sandbox from an enabled preference alone.
    import ctypes

    check_pid = ctypes.CDLL("/usr/lib/libsandbox.1.dylib").sandbox_check
    check_pid.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int]
    check_pid.restype = ctypes.c_int
    if pid <= 0 or check_pid(pid, None, 0) != 1:
        raise AssertionError("macOS did not confirm sandboxed page content")
    print("PASS macOS reports an active sandbox for the loopback content process")


def check(js, url):
    wait(js, f"gBrowser.selectedBrowser.currentURI.spec === {json.dumps(url)} && "
             "gBrowser.selectedBrowser.contentTitle === 'Kivo baseline'")
    status = js("""
        const app = Services.appinfo;
        const tab = gBrowser.selectedBrowser;
        const global = tab.browsingContext.currentWindowGlobal;
        const sandbox = Cc["@mozilla.org/sandbox/sandbox-settings;1"]
            .getService(Ci.mozISandboxSettings);
        const prefs = Services.prefs;
        const defaults = prefs.getDefaultBranch("");
        const keys = """ + json.dumps(list(EXPECTED)) + """;
        return {
            os: app.OS,
            multiprocess: app.browserTabsRemoteAutostart,
            fission: app.fissionAutostart,
            remote: tab.isRemoteBrowser && global.osPid > 0 && global.osPid !== app.processID,
            pid: global.osPid,
            content: global.documentPrincipal.isContentPrincipal,
            actor: global.getActor("CardInput").manager === global,
            updatePolicy: !Services.policies.isAllowed("appUpdate"),
            level: sandbox.effectiveContentSandboxLevel,
            configured: defaults.getIntPref("security.sandbox.content.level"),
            prefs: Object.fromEntries(keys.map(key => [key, [
                defaults.getBoolPref(key), prefs.getBoolPref(key), prefs.prefHasUserValue(key)
            ]]))
        };
    """)
    for key in ("multiprocess", "fission", "remote", "content", "actor", "updatePolicy"):
        if status[key] is not True:
            raise AssertionError(f"Gecko baseline failed for {key}")
    if status["os"] == "Darwin":
        check_mac_content_sandbox(status["pid"])
    minimum = {"WINNT": 9, "Darwin": 3}[status["os"]]
    if not status["level"] >= status["configured"] >= minimum:
        raise AssertionError(f"Unexpected content sandbox level {status['level']} "
                             f"(default {status['configured']}, minimum {minimum})")
    for key, expected in EXPECTED.items():
        values = status["prefs"][key]
        if values != [expected, expected, False]:
            raise AssertionError(f"{key} default, effective, user override = {values}")
    print(f"PASS {status['os']} Gecko defaults, sandbox level {status['level']}, "
          "remote content principal and CardInput registration")


def check_private_window(js):
    js("window.privateTest = window.OpenBrowserWindow({private: true})")
    try:
        wait(js, "window.privateTest?.CardFlows?.ready")
        result = js("""
            const win = window.privateTest;
            const services = ["database", "files", "backup", "library", "folderSync", "mcp"];
            return {
                private: win.gBrowser.selectedBrowser.browsingContext.usePrivateBrowsing,
                loaded: services.filter(key => !!win.CardFlows[key]),
                missing: services.filter(key => !m[key] &&
                    (key !== "mcp" || Services.appinfo.OS === "WINNT"))
            };
        """)
        if not result["private"] or result["loaded"] or result["missing"]:
            raise AssertionError(f"Unexpected private or regular window services: {result}")
        print("PASS private window omits persistent workspace services")
    finally:
        # Wait for the new private window to unload before quitting the
        # application. On macOS the close request itself is asynchronous.
        js("""window.privateUnloaded=false;
              window.privateTest.addEventListener('unload',()=>{window.privateUnloaded=true},{once:true});
              window.privateTest.close()""")
        wait(js, "window.privateUnloaded && window.privateTest.closed")
        js("delete window.privateTest;delete window.privateUnloaded")


@contextmanager
def packaged_browser(page=Page):
    if sys.platform == "win32" and not os.getenv("KIVO_TEST_STAGE"):
        raise RuntimeError("Set KIVO_TEST_STAGE to a packaged Windows stage")
    demo.use_staged_runtime()
    # Marionette's recommended prefs would disable Safe Browsing for this test.
    demo.PREFS = ('user_pref("remote.prefs.recommended", false);\n'
                  'user_pref("cardbrowser.firstFlight.v1", true);\n')
    with ThreadingHTTPServer(("127.0.0.1", 0), page) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        demo.SITES = [url]
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
                # With normal network services enabled, closing TLS sockets on
                # macOS can outlast the harness's five-second cleanup window.
                # Require a successful exit before any forced cleanup.
                with browser(Path(tmp) / "profile", clean_exit_timeout=35) as js:
                    yield js, url
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    with packaged_browser(UploadPage) as (js, url):
        check(js, url)
        print("PASS binary upload received intact with Fetch streaming disabled")
        # Exercise the real windowless system module, including its deadline.
        js("""
            const updates = ChromeUtils.importESModule("chrome://browser/content/KivoUpdate.sys.mjs");
            updates.withUpdateRequests(async get => {
                for (let i = 0; i < 2; i++) {
                    const response = await get(gBrowser.selectedBrowser.currentURI.spec);
                    if (!response.ok || !(await response.text()).includes("Kivo baseline"))
                        throw Error("Unexpected updater response");
                }
            }).then(() => window.updateTest = "ok", e => window.updateTest = String(e));
        """)
        wait(js, "!!window.updateTest")
        assert js("return window.updateTest") == "ok", js("return window.updateTest")
        print("PASS windowless updater requests and response bodies")
        check_private_window(js)
