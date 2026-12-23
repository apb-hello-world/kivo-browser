"""Check upgrade retries against Gecko's loopback telemetry collector only."""
import argparse
import os
import sys
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import tempfile
from threading import Thread
import time

from storage_test import browser, demo


class Collector(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        # Count only known report families. Do not retain paths, IDs or payloads.
        family = self.path.split("/")[3] if self.path.count("/") >= 3 else ""
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        if family in ("usage-reporting", "usage-deletion-request"):
            self.server.counts[family] += 1
        self.send_response(self.server.status)
        self.end_headers()


def exercise(profile, server):
    port = server.server_port
    for attempt in range(3):
        seeding = attempt == 0
        server.counts = Counter()
        server.status = 503 if seeding else 200
        demo.PREFS = (
            'user_pref("remote.prefs.recommended", false);\n'
            'user_pref("cardbrowser.firstFlight.v1", true);\n'
            f'user_pref("telemetry.fog.test.localhost_port", {port});\n'
            f'user_pref("datareporting.usage.uploadEnabled", {str(seeding).lower()});\n'
        )
        with browser(profile, urls=[], purge=False) as js:
            assert js('return Services.prefs.getIntPref("telemetry.fog.test.localhost_port")') == port
            assert js('return Services.prefs.getBoolPref("datareporting.usage.uploadEnabled")') == seeding
            if not seeding:
                # A local control verifies that the guard leaves deletion traffic alone.
                js(f'window.fetch("http://localhost:{port}/submit/firefox.desktop/usage-deletion-request/1/control",'
                   '{method:"POST",body:"{}",credentials:"omit"})')
            time.sleep(10)
        usage = server.counts["usage-reporting"]
        pending = sum(1 for f in profile.glob("**/pending_pings/*") if f.is_file())
        print(f"Launch {attempt + 1}: usage received {usage}, pending files {pending}", flush=True)
        if seeding:
            assert usage and pending, "Collector did not seed a retry"
        else:
            assert server.counts["usage-deletion-request"], "Missing deletion control"
            assert not usage, "Queued usage reached the receiver after opt-out"
    print("PASS queued usage blocked across restarts, deletion requests unaffected")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="Trusted Windows stage or Mac app")
    args = parser.parse_args()
    package = args.package.resolve(strict=True)
    if sys.platform == "darwin" and package.suffix == ".app":
        demo.EXE = package / "Contents/MacOS/Kivo"
    elif sys.platform == "win32" and (package / "runtime/Kivo.exe").is_file():
        os.environ["KIVO_TEST_STAGE"] = str(package)
        demo.use_staged_runtime()
    else:
        parser.error("Use a stage built for this operating system")
    with ThreadingHTTPServer(("127.0.0.1", 0), Collector) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as folder:
                exercise(Path(folder) / "profile", server)
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    main()
