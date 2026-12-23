"""Opt-in, signed-out smoke test against public Spotify and Netflix pages."""
from pathlib import Path
import tempfile

from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.SITES = ["https://open.spotify.com/", "https://www.netflix.com/", "about:blank"]
demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'

with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp, browser(Path(tmp)/"profile") as js:
    js("""
        m.closeOverview();
        [window.music, window.movies, window.control] = [...gBrowser.tabs];
        window.notice = b => b.parentElement.querySelector(".kivo-playback-notice");
        window.covered = (b, service) => {
            const n = notice(b);
            if (!n || !n.querySelector("h1").textContent.startsWith(service) ||
                n.querySelector("button,a,input") || b.ownerDocument.defaultView.getComputedStyle(b).visibility !== "hidden")
                return false;
            const r = n.getBoundingClientRect(), a = b.getBoundingClientRect();
            return r.width > 1 && r.height > 1 &&
                ["left", "top", "right", "bottom"].every(k => Math.abs(r[k] - a[k]) < 1);
        };
        window.principal = Services.scriptSecurityManager.getSystemPrincipal();
        gBrowser.selectedTab = music;
    """)
    wait(js, "covered(music.linkedBrowser,'Spotify') && !music.hasAttribute('busy')")
    assert js("""const box = gBrowser.getNotificationBox(music.linkedBrowser);
        return !box.getNotificationWithValue("drmContentCDMInstalling") &&
               !box.getNotificationWithValue("drmContentDisabled")""")
    assert js("return !m.previewToken(music) && !notice(control.linkedBrowser)")
    js("gBrowser.selectedTab = movies")
    wait(js, "covered(movies.linkedBrowser,'Netflix')")
    assert js("return !m.previewToken(movies)")
    print("PASS both notices, normal neighbor and preview exclusion")

    js("""gBrowser.selectedTab = music;
        m.floatLive(music);
        window.host = [...m.floatViews].at(-1)""")
    wait(js, "m.floatBrowser(music) && covered(m.floatBrowser(music),'Spotify')")
    assert js("return !notice(music.linkedBrowser)")
    js("host.close()")
    wait(js, "!m.floatBrowser(music) && covered(music.linkedBrowser,'Spotify')")
    print("PASS live Float transfer and return")

    js("""music.linkedBrowser.loadURI(Services.io.newURI("about:blank#open.spotify.com"),
        {triggeringPrincipal:principal})""")
    wait(js, "music.linkedBrowser.currentURI.spec.startsWith('about:blank') && !notice(music.linkedBrowser)")
    assert js("return getComputedStyle(music.linkedBrowser).visibility === 'visible'")
    js("music.linkedBrowser.goBack()")
    wait(js, "covered(music.linkedBrowser,'Spotify')")
    print("PASS navigation away and Back")

    assert js("""return m.openPeek(music.linkedBrowser,"https://www.netflix.com/",
        {triggeringPrincipal:principal})""")
    wait(js, "m.peek && covered(m.peek.tab.linkedBrowser,'Netflix')")
    assert js("return m.peek.bar.isConnected && !m.peek.bar.closest('.kivo-playback-notice')")
    print("PASS Peek retains its own toolbar")
