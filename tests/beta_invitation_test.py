"""Rehearse a real local invitation with the private website's in-memory outbox."""
import http.client
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from storage_test import browser, demo, wait


def request(port, path, body=None, expected=200):
    # Pin this harness to the development server. Never follow an email URL.
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        headers = {"Origin": f"http://127.0.0.1:{port}", "Content-Type": "application/json"}
        conn.request("GET" if body is None else "POST", path,
                     None if body is None else json.dumps(body), headers)
        response = conn.getresponse()
        assert response.status == expected, (path, response.status)
        data = response.read()
        return data if path == "/download" else json.loads(data)
    finally:
        conn.close()


def rehearse(directory, port):
    demo.use_staged_runtime()
    demo.TEST_BETA_GATE = True
    request(port, "/api/waitlist", {"email": "readiness@example.org"})
    row, = request(port, "/admin/list")
    request(port, "/admin/send", {k: row[k] for k in ("id", "requested")})
    email, = request(port, "/outbox")
    assert re.findall(r"https://\S+", email["text"]) == ["https://kivo-browser.app/download"]
    code, = re.findall(r"(?m)^(?:[A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$", email["text"])
    assert b"Download Kivo" in request(port, "/download")
    assert request(port, "/admin/list")[0]["redeemed"] is None
    for name, status in (("first", 200), ("second", 403)):
        with browser(directory / name, urls=[]) as js:
            wait(js, "document.querySelector('#kivo-beta[open]')")
            # Bridge the exact request to the loopback Worker without changing
            # the packaged browser's URL, settings or trust configuration.
            js("""
              window.fetch = (url, options) => new Promise(resolve => {
                if (url !== 'https://kivo-browser.app/api/redeem') throw Error();
                window.pendingCode = JSON.parse(options.body);
                window.complete = (status, data) => resolve(new Response(JSON.stringify(data), {status}));
              });
              document.querySelector('#kivo-beta input').value = """ + json.dumps(code) + """;
              document.querySelector('#kivo-beta form').requestSubmit();
            """)
            wait(js, "window.pendingCode")
            result = request(port, "/api/redeem", js("return window.pendingCode"), status)
            js(f"window.complete({status}, {json.dumps(result)})")
            if status == 200:
                wait(js, "!document.querySelector('#kivo-beta') && document.querySelector('#kivo-tour[open]')")
                assert request(port, "/admin/list")[0]["redeemed"]
            else:
                wait(js, "document.querySelector('#kivo-beta [role=status]').textContent.includes('already used')")
    print("PASS local invitation, download, first launch, onboarding and second profile rejection")


if __name__ == "__main__":
    site = Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with subprocess.Popen(["node", "local.mjs", "--ephemeral"], cwd=site, stdout=subprocess.PIPE, text=True) as server:
            try:
                line = server.stdout.readline().strip()
                match = re.fullmatch(r"Local Kivo website at http://127\.0\.0\.1:(\d+)", line)
                if not match or match[1] == "4173":
                    raise RuntimeError("Expected the isolated local website on a temporary port")
                rehearse(Path(tmp), int(match[1]))
            finally:
                server.terminate()
