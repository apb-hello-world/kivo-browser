"""Sample a disposable profile from first run through exit and a second launch."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from ipaddress import ip_address
import json
import os
from pathlib import Path
import sys
import tempfile
from threading import Event
import time

from gecko_network_audit import OBSERVE, SNAPSHOT
from storage_test import browser, demo, run, wait


# Take a synchronous snapshot while the profile is still available. This
# does not cover later shutdown tasks or external helper processes.
AT_QUIT = """
    const audit = window.networkAudit;
    const file = Services.dirsvc.get("ProfD", Ci.nsIFile);
    file.append("audit-quit.json");
    Services.obs.addObserver(function finish() {
        Services.obs.removeObserver(finish, "quit-application-granted");
        audit.stop();
        const result = JSON.stringify(Object.fromEntries(audit.events));
        const stream = Cc["@mozilla.org/network/file-output-stream;1"]
            .createInstance(Ci.nsIFileOutputStream);
        stream.init(file, 0x02 | 0x08 | 0x80, 0o600, 0);
        try { stream.write(result, result.length); } finally { stream.close(); }
    }, "quit-application-granted");
"""


def onboard(js):
    wait(js, "document.querySelector('#kivo-beta[open]')")
    # Stub only the activation call. Never send the test code to the service.
    js("""
        const original = window.fetch;
        window.fetch = async function(url, ...args) {
            if (url !== "https://kivo-browser.app/api/redeem")
                return original.call(window, url, ...args);
            window.fetch = original;
            return {ok: true, json: async () => ({ok: true})};
        };
        document.querySelector("#kivo-beta input").value = "B".repeat(20);
        document.querySelector("#kivo-beta form").requestSubmit();
    """)
    wait(js, "document.querySelector('#kivo-tour[open]')")
    js("document.querySelector('#kivo-tour > div').shadowRoot.querySelector('.skip').click()")
    wait(js, "!document.querySelector('#kivo-tour') && m.ready")


def sample_sockets(process, attached, quit_file):
    """Observe only this test process tree. Never export addresses or ports."""
    import psutil

    root = psutil.Process(process.pid)
    tracked = {root}
    seen = set()
    counts = {key: Counter() for key in ("early", "attached", "shutdown")}
    remote = []
    while tracked and process.poll() is None:
        phase = "shutdown" if quit_file.exists() else "attached" if attached.is_set() else "early"
        bucket = counts[phase]
        bucket["samples"] += 1
        for proc in tuple(tracked):
            try:
                if not proc.is_running() or proc.status() == psutil.STATUS_ZOMBIE:
                    tracked.discard(proc)
                    continue
                tracked.update(proc.children())
                for sock in proc.net_connections(kind="tcp"):
                    if not sock.raddr or sock.status not in (psutil.CONN_SYN_SENT, psutil.CONN_ESTABLISHED):
                        continue
                    key = (proc, sock.laddr, sock.raddr)
                    if key in seen:
                        continue
                    seen.add(key)
                    address = ip_address(sock.raddr.ip)
                    address = getattr(address, "ipv4_mapped", None) or address
                    bucket["loopback" if address.is_loopback else "non_loopback"] += 1
                    if not address.is_loopback:
                        remote.append((phase, address))
            except psutil.NoSuchProcess:
                tracked.discard(proc)
            except psutil.AccessDenied:
                bucket["access_denied"] += 1
        time.sleep(.05)
    return counts, remote


def read_cache(js):
    return run(js, """
        const dashboard = Cc["@mozilla.org/network/dashboard;1"].getService(Ci.nsIDashboard);
        const dns = await new Promise(resolve => dashboard.requestDNSInfo(resolve));
        return dns.entries.map(e => [window.networkAudit.host(e.hostname), e.hostaddr]);
    """)


def summarize_sockets(counts, remote, cache):
    # DNS records suggest possible services. A shared address is ambiguous.
    aliases = defaultdict(set)
    for name, addresses in cache:
        for address in addresses:
            aliases[ip_address(address)].add(name)
    for phase, address in remote:
        names = aliases[address]
        label = next(iter(names)) if len(names) == 1 else "shared" if names else "unmatched"
        counts[phase].setdefault("dns_candidates", Counter())[label] += 1
    return counts


def sample(profile, package, first, seconds, sockets=False):
    if sys.platform == "win32":
        os.environ["KIVO_TEST_STAGE"] = str(package)
        demo.use_staged_runtime()
    else:
        demo.EXE = package / "Contents/MacOS/Kivo"
    output = profile / "audit-quit.json"
    output.unlink(missing_ok=True)
    attached = Event()

    def watch(process):
        nonlocal monitor
        monitor = pool.submit(sample_sockets, process, attached, output)

    monitor = None
    with ThreadPoolExecutor(max_workers=1) as pool, browser(
        profile, urls=[], purge=False, on_launch=watch if sockets else None
    ) as js:
        js(OBSERVE)
        attached.set()
        js(AT_QUIT)
        startup = run(js, SNAPSHOT)
        cache = read_cache(js) if sockets else []
        if first:
            onboard(js)
        else:
            wait(js, "m.ready && !document.querySelector('#kivo-beta, #kivo-tour')")
        wait(js, "Services.prefs.getBoolPref('cardbrowser.beta.activated', false) && "
                 "Services.prefs.getBoolPref('cardbrowser.firstFlight.v1', false)")
        time.sleep(seconds)
        active = run(js, SNAPSHOT)
        if sockets:
            cache.extend(read_cache(js))
    result = {"startup": startup, "active": active,
              "until_quit_granted": {"events": json.loads(output.read_text()), "dns": [], "http": []}}
    if monitor:
        result["tcp_first_seen"] = summarize_sockets(*monitor.result(), cache)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path, help="Windows stage or staged Kivo.app")
    parser.add_argument("--previous", type=Path, help="Optional trusted earlier package for first run")
    parser.add_argument("--seconds", type=int, default=30)
    parser.add_argument("--sockets", action="store_true", help="Sample test process TCP sockets with psutil")
    args = parser.parse_args()
    if sys.platform not in ("darwin", "win32") or args.seconds < 1:
        parser.error("Use Windows or macOS and a positive interval")
    demo.TEST_BETA_GATE = True
    demo.PREFS = 'user_pref("remote.prefs.recommended", false);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        profile = Path(tmp) / "fresh"
        for first, package in [(True, args.previous or args.candidate), (False, args.candidate)]:
            print(json.dumps(sample(profile, package.resolve(strict=True), first, args.seconds, args.sockets),
                             sort_keys=True), flush=True)


if __name__ == "__main__":
    main()
