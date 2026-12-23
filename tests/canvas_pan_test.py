"""Check live panel boundaries during a drag, before pointer release."""
from pathlib import Path
import tempfile

from canvas_perf import static_sites
from storage_test import browser, demo, wait


def pointer(js, *actions):
    js.call("WebDriver:PerformActions", actions=[dict(
        type="pointer", id="mouse", parameters={"pointerType": "mouse"},
        actions=list(actions),
    )])


def move(x, y):
    return dict(type="pointerMove", origin="viewport", duration=80, x=x, y=y)


def check_edges(js):
    js.call("WebDriver:SetWindowRect", width=1440, height=960)
    wait(js, "m.board().length === 12 && m.board().every(b => !b.t.hasAttribute('busy'))")
    js("""
        const deck = gBrowser.tabpanels;
        const start = m.board()[5];
        window.start = {x:start.x, y:start.y, zoom:1};
        m.restoreCamera(window.start);
        window.visible = () => {
            const {x,y} = m.camera();
            return m.board().filter(b => b.x+b.w>x && b.x<x+deck.clientWidth &&
                                        b.y+b.h>y && b.y<y+deck.clientHeight);
        };
        window.complete = () => window.visible().every(b => m.mounted(b.t));
    """)
    wait(js, "m.camera().x === window.start.x && window.complete()")
    js("window.seen = new Set(window.visible().map(b => b.t))")
    x, y = js("""const r = gBrowser.tabpanels.getBoundingClientRect();
        return [Math.round(r.left+300), Math.round(r.top+300)]""")
    pointer(js, move(x, y), dict(type="pointerDown", button=1))
    try:
        # First move parallel to a row boundary, then expose each adjacent row.
        for dx, dy in [(32, 0), (32, 35), (400, 130), (-60, -55), (0, 0)]:
            pointer(js, move(x + dx, y + dy))
            wait(js, f"""gBrowser.tabpanels.parentElement.hasAttribute('panning') &&
                Math.abs(m.camera().x - window.start.x + {dx}) < 1 &&
                Math.abs(m.camera().y - window.start.y + {dy}) < 1 && window.complete()""")
            if (dx, dy) == (32, 0):
                assert js("""return m.board().every(b => !m.mounted(b.t) ||
                    window.seen.has(b.t) || window.visible().some(v => v.t === b.t))""")
    finally:
        pointer(js, dict(type="pointerUp", button=1))
    wait(js, """!gBrowser.tabpanels.style.translate && window.complete() &&
        m.board().filter(b => m.mounted(b.t)).length === window.seen.size""")
    print("PASS aligned pan, both row boundaries, reversal and panel cleanup")


if __name__ == "__main__":
    static_sites(count=12)
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp) / "profile") as js:
            check_edges(js)
