"""Exercise Cloud storage with real Kivo profiles and a disposable local WSGI server."""
import argparse
from collections import Counter
from contextlib import contextmanager
import http.client
import json
from pathlib import Path
import secrets
import sys
import tempfile
import threading
import time
import tracemalloc
import uuid
from wsgiref.simple_server import make_server, WSGIRequestHandler

from storage_test import browser, demo, run, wait

ORIGIN = "https://cloud.example.invalid"
VAULT = ORIGIN + "/v1/home"
SIZE = 4 << 20


class Quiet(WSGIRequestHandler):
    def log_message(self, *args):
        pass


class Probe:
    """Record payload sizes and handler time, never paths, credentials or bodies."""

    def __init__(self, cloud):
        self.cloud = cloud
        self.delay = 0
        self.failures = 0
        self.requests = []
        self.retries = []
        self.race = False

    def __call__(self, env, start):
        method = env["REQUEST_METHOD"]
        kind = env["PATH_INFO"].split("/")[-1].split(".")[-1] or "list"
        if self.delay:
            time.sleep(self.delay)
        if self.failures:
            self.retries.append(time.monotonic())
            self.failures -= 1
            start("503 Service Unavailable", [("Content-Length", "0")])
            return [b""]
        if self.retries and len(self.retries) == 2:
            self.retries.append(time.monotonic())
        if self.race and method == "PUT" and kind == "replica":
            # Simulate an intervening write after the final listing.
            self.race = False
            name = env["PATH_INFO"].split("/")[-1]
            with self.cloud.database() as db:
                db.execute("UPDATE blobs SET tag=? WHERE name=?", (new_tag(), name))
        before = time.thread_time()
        body = self.cloud.app(env, start)
        cpu = time.thread_time() - before
        self.requests.append((method + "-" + kind, int(env.get("CONTENT_LENGTH") or 0),
                              sum(map(len, body)), cpu))
        return body

    @contextmanager
    def measure(self, name):
        offset = len(self.requests)
        start = time.monotonic()
        yield
        rows = self.requests[offset:]
        print(name, round((time.monotonic()-start)*1000), "ms", len(rows), "requests",
              sum(r[1] for r in rows), "up", sum(r[2] for r in rows), "down",
              round(sum(r[3] for r in rows)*1000, 1), "ms server CPU",
              dict(Counter(r[0] for r in rows)), flush=True)

    def enroll(self, port, name):
        with self.cloud.database() as db:
            invitation = self.cloud.invite(db, "bench", name)
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        try:
            conn.request("POST", "/v1/session", headers={
                "X-Kivo-Storage": "1", "Authorization": "Bearer " + invitation})
            response = conn.getresponse()
            assert response.status == 201
            return json.loads(response.read())["token"]
        finally:
            conn.close()


def init(js, port, token):
    # Substitute the fixture origin and device credential only in this browser window.
    js(f"""
        m.closeOverview();
        const real=window.fetch.bind(window);
        window.fetch=(url,opts)=>{{
            if(typeof url!=="string" || !url.startsWith("{ORIGIN}/v1/"))return real(url,opts);
            opts.headers.Authorization="Bearer "+{json.dumps(token)};
            window.requested=true;
            return real(url.replace("{ORIGIN}","http://127.0.0.1:{port}"),opts);
        }};
        const render=m.syncOptions.render;
        m.syncOptions.render=(active,busy)=>{{
            render(active,busy);
            if(!busy && window.requested)window.done=true;
        }};
    """)


def sync(js, create=None):
    action = "m.folderSync.sync()"
    if create is not None:
        action = f'm.folderSync.connect("{VAULT}","disposable sync phrase",{json.dumps(create)},()=>true)'
    assert run(js, "return await " + action), js("return m.folderSync.status")


def automatic(js, advance=False, success=True):
    if advance:
        # Advance the chrome clock past the periodic check without a five-minute wait.
        js("const now=window.Date.now;window.Date.now=()=>now()+301000")
    js("""window.done=window.requested=false;
          window.dispatchEvent(new window.Event("activate"))""")
    wait(js, "window.done")
    status = js("return m.folderSync.status")
    assert (not status) == success, status


def edit(js, body):
    js('const n=m.canvasItems.all().find(n=>n.id==="sample-note");n.body=' +
       json.dumps(body) + ';m.canvasItems.bodyChanged(n)')


def new_tag():
    return '"' + secrets.token_hex(32) + '"'


def check_recovery(js, probe, profile):
    def transfers(start, operation):
        return sum(row[0] == operation for row in probe.requests[start:])

    def local_file():
        name = js('return m.canvasItems.all().find(n=>n.asset).asset.hash')
        return profile / "kivo-files" / (name + ".bin")

    # Damage a single byte without changing the file size.
    with local_file().open("r+b") as dest:
        dest.write(b"X")
    start = len(probe.requests)
    automatic(js, advance=True)
    assert transfers(start, "GET-asset") == 1
    assert run(js, "return await m.files.verifiedLocal(m.canvasItems.all().find(n=>n.asset).asset)")
    with probe.cloud.database() as db:
        db.execute("UPDATE blobs SET tag=? WHERE name LIKE '%.asset'", (new_tag(),))
    start = len(probe.requests)
    automatic(js)
    assert transfers(start, "GET-asset") == 1
    with probe.cloud.database() as db:
        db.execute("DELETE FROM blobs WHERE name LIKE '%.asset'")
    start = len(probe.requests)
    automatic(js)
    assert transfers(start, "PUT-asset") == 1
    print("PASS same-size local damage, changed Cloud tag and missing remote file")
    edit(js, "stale writer")
    probe.race = True
    assert not run(js, "return await m.folderSync.sync()")
    assert not probe.race and "cloud copy changed" in js("return m.folderSync.status")
    sync(js)
    print("PASS stale write rejected and retried")


def exercise(root, probe, port, delay, legacy):
    with browser(root / "sender") as a, browser(root / "receiver") as b:
        init(a, port, probe.enroll(port, "desktop"))
        init(b, port, probe.enroll(port, "laptop"))
        run(a, f"""
            m.canvasItems.all().push({{id:"sample-note",space:m.activeSpace().id,title:"Sample",
                body:"first",x:1000,y:1000,w:320,h:200}});
            m.canvasItems.save();
            await m.files.add([new window.File([new Uint8Array({SIZE}).fill(7)],"fixture.bin")]);
            await m.database.flush();
        """)
        with probe.measure("create"):
            sync(a, True)
        with probe.measure("join"):
            sync(b, False)
        b("m.folderSync.pause()")
        sync(a)
        sync(a)
        automatic(a)  # warm the freshly written replica
        probe.delay = delay
        start = len(probe.requests)
        with probe.measure("slow idle"):
            automatic(a)
        assert [r[0] for r in probe.requests[start:]] == ["GET-vault", "GET-list"]
        assert (probe.requests[-1][2] > 0) == legacy, "Unexpected idle inventory payload"
        edit(a, "second")
        with probe.measure("slow edit"):
            automatic(a)
        probe.delay = 0
        automatic(a)
        start = len(probe.requests)
        with probe.measure("five minute"):
            automatic(a, advance=True)
        assert not any(r[0].endswith("-asset") for r in probe.requests[start:])
        assert any(r[0] == "GET-replica" for r in probe.requests[start:])
        start = len(probe.requests)
        with probe.measure("manual"):
            sync(a)
        assert any(r[0] == "GET-asset" for r in probe.requests[start:])
        check_recovery(a, probe, root / "sender")
        edit(a, "after retry")
        start = len(probe.requests)
        probe.failures = 2
        automatic(a, success=False)
        for _ in range(200):
            wrote = any(r[0] == "PUT-replica" for r in probe.requests[start:])
            if len(probe.retries) == 3 and wrote and a("return !m.folderSync.status"):
                break
            time.sleep(.1)
        else:
            raise AssertionError("Automatic publication did not recover")
        gaps = [round(y-x, 2) for x, y in zip(probe.retries, probe.retries[1:])]
        print("Retry intervals", gaps, flush=True)
        assert len(gaps) == 2 and gaps[0] >= 3.9 and gaps[1] >= 7.9
        wait(a, "(m.folderSync.pause(),m.database.syncOwner!==window)")
        sync(b, False)
        assert run(b, """
            const notes=m.canvasItems.all();
            const bytes=await m.files.read(notes.find(n=>n.asset).asset);
            return notes.find(n=>n.id==="sample-note").body==="after retry" &&
                bytes.length===4194304 && bytes.every(v=>v===7);
        """)
        print("PASS peer received the pending edit and original attachment")


def large_listing(probe, port, legacy):
    """Measure metadata overhead independently of browser and attachment decoding."""
    token = probe.enroll(port, "listing")
    with probe.cloud.database() as db:
        data = bytes(4096)
        tag = '"' + probe.cloud.digest(data) + '"'
        db.executemany("INSERT INTO blobs VALUES ('bench','large','',?,?,?)",
                       ((str(uuid.uuid4()) + ".asset", tag, data) for _ in range(1000)))
    headers = {"X-Kivo-Storage": "1", "Authorization": "Bearer " + token}
    for conditional in (False, True):
        if conditional:
            if legacy:
                return
            headers["If-None-Match"] = tag
        with probe.measure("1000 objects x 30 " + ("conditional" if conditional else "full")):
            for _ in range(30):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    conn.request("GET", "/v1/large/", headers=headers)
                    response = conn.getresponse()
                    body = response.read()
                    if conditional:
                        assert response.status == 304 and not body
                    else:
                        assert response.status == 200 and len(json.loads(body)) == 1000
                        tag = response.getheader("ETag")
                finally:
                    conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cloud", type=Path, help="Kivo Cloud source directory")
    parser.add_argument("--delay-ms", type=int, default=100)
    parser.add_argument("--legacy", action="store_true", help="Expect a server without listing ETags")
    args = parser.parse_args()
    sys.path.insert(0, str(args.cloud.resolve()))
    import cloud

    demo.SITES = ["about:blank"]
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        cloud.DB = str(Path(tmp) / "bench.db")
        cloud.initialize()
        with cloud.database() as db:
            db.execute("INSERT INTO accounts VALUES (?,?)", ("bench", 64 << 20))
        probe = Probe(cloud)
        with make_server("127.0.0.1", 0, probe, handler_class=Quiet) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            tracemalloc.start()
            try:
                exercise(Path(tmp), probe, server.server_port, args.delay_ms / 1000, args.legacy)
                print("Harness peak traced MiB", round(tracemalloc.get_traced_memory()[1]/1048576, 2))
                tracemalloc.stop()
                with cloud.database() as db:
                    print("Stored bytes and objects", cloud.usage(db, "bench"))
                    assert db.execute("PRAGMA quick_check").fetchone() == ("ok",)
                large_listing(probe, server.server_port, args.legacy)
            finally:
                server.shutdown()
