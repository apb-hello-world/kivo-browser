"""Exercise sleep protections with real playback and a leave-page handler."""
import base64
import io
from pathlib import Path
import tempfile
import wave

from canvas_perf import static_sites
from storage_test import browser, demo, run, wait


def playback_sites():
    # Gecko ignores all-zero samples. Silence this test profile at the
    # output stage while letting the media controller see a real signal.
    demo.PREFS += 'user_pref("media.volume_scale", "0.0");\n'
    demo.PREFS += 'user_pref("media.autoplay.default", 0);\n'
    demo.PREFS += 'user_pref("media.block-autoplay-until-in-foreground", false);\n'
    audio = io.BytesIO()
    with wave.open(audio, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(8000)
        wav.writeframes((b"\x40\x00" * 8 + b"\xc0\xff" * 8) * 2500)
    static_sites(count=8, extra_html=b"""<script>
        if (location.pathname === "/6") {
            window.player = new Audio("data:audio/wav;base64,%s");
            player.loop = true;
            player.onplaying = () => document.title = "Playing";
            player.play();
        }
        if (location.pathname === "/7") {
            window.addEventListener("beforeunload", () => {});
            document.title = "Editor";
        }
    </script>""" % base64.b64encode(audio.getvalue()))


def check_playback(js):
    js("""m.restoreCamera({x:0, y:0, zoom:1});
        Services.prefs.setIntPref("cardbrowser.sleepMinutes", 5);
        window.tabsToCheck = Array.from(gBrowser.tabs);
    """)
    wait(js, """tabsToCheck.length === 8 && tabsToCheck.every(t => !t.hasAttribute('busy')) &&
        tabsToCheck.some(t => t.label === 'Playing') && tabsToCheck.some(t => t.label === 'Editor')""")
    js("""
        window.playerTab = tabsToCheck.find(t => t.label === "Playing");
        window.editorTab = tabsToCheck.find(t => t.label === "Editor");
        m.togglePin(playerTab);
        window.playing = () => playerTab.soundPlaying ||
            playerTab.linkedBrowser.browsingContext?.mediaController?.isPlaying;
    """)
    wait(js, "playing() && editorTab.linkedBrowser.hasBeforeUnload")
    assert js("return m.protectRemoteClose(playerTab) && !m.protectRemoteClose(gBrowser.selectedTab)")
    assert js("return m.protectRemoteClose(editorTab) && !m.protectRemoteClose(editorTab,true)")
    assert js("""return !m.keepPinnedAwake() && [playerTab, editorTab].every(t =>
        !m.mounted(t) && t !== gBrowser.selectedTab)""")
    assert run(js, "return await m.sleepInactive(true)") > 0
    assert run(js, "return await m.sleepInactive(false, Date.now() + 360000)") == 0
    assert js("""return playing() && m.isPinned(playerTab) && editorTab.linkedPanel &&
        [playerTab, editorTab].every(t => !t.hasAttribute("pending"))""")
    print("PASS background playback and leave-page protection during manual and idle sleep")


if __name__ == "__main__":
    playback_sites()
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp) / "profile") as js:
            check_playback(js)
