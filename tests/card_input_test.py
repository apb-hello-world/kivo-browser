"""Exercise real CardInput delivery across a frame and document change."""
import json

from gecko_baseline_test import Page, packaged_browser
from storage_test import wait


class FramePage(Page):
    def do_GET(self):
        body = b"<!doctype html><title>Second</title>"
        if self.path == "/":
            body = (b"<!doctype html><title>First</title>"
                    b"<iframe style='position:fixed;inset:0;width:50%;height:100%' "
                    b"srcdoc='<p>Frame</p>'></iframe>")
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def click(js, x):
    js.call("Marionette:SetContext", value="content")
    try:
        js.call("WebDriver:PerformActions", actions=[{
            "type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"},
            "actions": [
                {"type": "pointerMove", "x": x, "y": 80},
                {"type": "pointerDown", "button": 1},
                {"type": "pointerUp", "button": 1},
            ],
        }])
    finally:
        js.call("Marionette:SetContext", value="chrome")


def check(js, url):
    wait(js, """gBrowser.selectedBrowser.contentTitle === 'First' &&
        gBrowser.selectedBrowser.browsingContext.children[0]?.currentWindowGlobal?.isActiveInTab""")
    width = js("""
        const b = gBrowser.selectedBrowser;
        const {currentInputBrowser} =
            ChromeUtils.importESModule("chrome://browser/content/CardInputParent.sys.mjs");
        const top = b.browsingContext.currentWindowGlobal;
        const frame = b.browsingContext.children[0].currentWindowGlobal;
        window.oldInputs = () => [top, frame].map(global => currentInputBrowser(global) === b);
        window.inputEvents = [];
        const original = m.pageInput;
        m.pageInput = (browser, name, data, source) => {
            if (name === "press" || name === "release") {
                const document = source === top ? "top" : source === frame ? "frame" : "second";
                window.inputEvents.push(document + ":" + name);
            }
            return original(browser, name, data, source);
        };
        return b.clientWidth;
    """)
    assert js("return window.oldInputs()") == [True, True]
    click(js, 80)
    wait(js, "window.inputEvents.includes('frame:release')")
    click(js, int(width * 0.75))
    wait(js, "window.inputEvents.includes('top:release')")
    js("gBrowser.selectedBrowser.loadURI(Services.io.newURI(" + json.dumps(url + "next") +
       "), {triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal()})")
    wait(js, "gBrowser.selectedBrowser.contentTitle === 'Second'")
    assert js("return window.oldInputs()") == [False, False]
    click(js, 80)
    wait(js, "window.inputEvents.includes('second:release')")
    events = js("return window.inputEvents")
    assert events == ["frame:press", "frame:release", "top:press", "top:release",
                      "second:press", "second:release"], events
    print("PASS active frame, top-level input, retired documents and replacement page")


if __name__ == "__main__":
    with packaged_browser(FramePage) as (js, url):
        check(js, url)
