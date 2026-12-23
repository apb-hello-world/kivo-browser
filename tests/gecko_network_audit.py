"""Sample destination hosts in a disposable packaged Kivo profile."""
import argparse
import json
import time

from gecko_baseline_test import packaged_browser
from storage_test import run, wait


# Keep addresses, paths, headers and payloads out of the report. Observer
# callbacks start after Marionette connects, so sample Gecko's startup caches
# separately. An HTTP connection entry alone does not imply a request was sent.
OBSERVE = """
    const topics = ["http-on-modify-request", "http-on-examine-response"];
    const audit = window.networkAudit = {
        events: new Map(),
        // Gecko probes the redirect with a one-byte range before a separate
        // download. Compare targets in memory only. Never emit a URL or ID.
        targets: new Map(),
        component(channel, host) {
            const origin = channel.originalURI;
            if (origin.asciiHost === "update.googleapis.com" &&
                origin.filePath === "/service/update2/crx") {
                for (const name of ["widevinecdm", "widevinecdm-l1"]) {
                    const id = Services.prefs.getStringPref("media.gmp-" + name + ".chromium-guid", "");
                    if (id && origin.query.toLowerCase().includes("id%3d" + id + "%26")) {
                        if (host !== "update.googleapis.com") this.targets.set(name, channel.URI);
                        return " " + name + " check";
                    }
                }
            }
            for (const [name, uri] of this.targets) {
                if (uri.equals(channel.URI)) return " " + name + " same target";
            }
            return " unclassified";
        },
        observe(subject, topic) {
            const channel = subject.QueryInterface(Ci.nsIHttpChannel);
            const mode = channel.loadInfo.originAttributes.privateBrowsingId ? "private" : "regular";
            const kind = topic === topics[0] ? "request" : "response";
            const host = this.host(channel.URI.asciiHost);
            let category = "";
            if (host === "incoming.telemetry.mozilla.org") {
                // Only count known ping families. Never record a URL or ping identifier.
                const family = channel.URI.filePath.split("/")[3];
                const known = ["usage-reporting", "usage-deletion-request", "deletion-request",
                               "newtab", "baseline", "metrics", "events", "first-startup"];
                category = " " + (known.includes(family) ? family : "unclassified");
            } else if (host === "update.googleapis.com" || host === "dl.google.com" || host.endsWith(".gvt1.com")) {
                category = this.component(channel, host);
            }
            const key = mode + " " + kind + " " + host + category;
            this.events.set(key, (this.events.get(key) || 0) + 1);
        },
        host(value) {
            if (value === "127.0.0.1") return "loopback";
            return /^[a-z0-9.-]+[.][a-z]{2,}$/i.test(value) ? value.toLowerCase() : "other";
        },
        stop() {
            for (const topic of topics) Services.obs.removeObserver(this, topic);
        }
    };
    for (const topic of topics) Services.obs.addObserver(audit, topic);
"""

SNAPSHOT = """
    const audit = window.networkAudit;
    const dashboard = Cc["@mozilla.org/network/dashboard;1"].getService(Ci.nsIDashboard);
    const dns = await new Promise(resolve => dashboard.requestDNSInfo(resolve));
    const http = await new Promise(resolve => dashboard.requestHttpConnections(resolve));
    const names = values => Array.from(new Set(values.map(x => audit.host(x)))).sort();
    const events = Object.fromEntries(audit.events);
    audit.events.clear();
    return {dns: names(dns.entries.map(e => e.hostname)),
            http: names(http.connections.map(c => c.host)), events};
"""


def sample(js, url, seconds):
    wait(js, "gBrowser.selectedBrowser.contentTitle === 'Kivo baseline'")
    js(OBSERVE)
    try:
        startup = run(js, SNAPSHOT)
        js("gBrowser.selectedBrowser.reload()")
        time.sleep(seconds)
        regular = run(js, SNAPSHOT)
        js("window.auditPrivate = window.OpenBrowserWindow({private: true})")
        wait(js, "window.auditPrivate?.CardFlows?.ready")
        js("window.auditPrivate.gBrowser.selectedBrowser.loadURI(Services.io.newURI("
           + json.dumps(url) + "), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})")
        wait(js, "window.auditPrivate.gBrowser.selectedBrowser.contentTitle === 'Kivo baseline'")
        time.sleep(seconds)
        private = run(js, SNAPSHOT)
        for mode, result in (("regular", regular), ("private", private)):
            if not result["events"].get(mode + " response loopback"):
                raise AssertionError(f"Missing {mode} loopback response control")
        installed = js("""
            return ["gmp-gmpopenh264", "gmp-widevinecdm", "gmp-widevinecdm-l1"]
                .filter(id => Services.prefs.getStringPref("media." + id + ".version", ""));
        """)
        return {"startup": startup, "idle": regular, "private_window_open": private,
                "plugins_with_version": installed}
    finally:
        js("window.networkAudit.stop(); delete window.networkAudit;"
           "window.auditPrivate?.close(); delete window.auditPrivate")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=int, default=30, help="seconds per idle period")
    args = parser.parse_args()
    if args.seconds < 1:
        parser.error("Choose a positive duration")
    with packaged_browser() as (js, url):
        print(json.dumps(sample(js, url, args.seconds), sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
