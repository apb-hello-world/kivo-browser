"""Website sleep exceptions in the real card menu and an isolated profile."""
import tempfile
from pathlib import Path

from canvas_perf import static_sites
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()
demo.PREFS += 'user_pref("cardbrowser.navigation.behavior","Always open");\n'
static_sites(count=8)
demo.SITES[-1] = demo.SITES[-1].replace("127.0.0.1", "localhost")
with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    profile = Path(tmp) / "sleep"
    with browser(profile) as js:
        js("""
            m.closeOverview();
            Services.prefs.setIntPref("cardbrowser.sleepMinutes",5);
            m.restoreCamera({x:0,y:0,zoom:1});
            window.targets=()=>Array.from(gBrowser.tabs).filter(t=>m.sleepHost(t)==="127.0.0.1");
            window.showChoice=()=>{
              const node=[...document.querySelectorAll(".nav-card")].find(b=>b.cardTab===subject);
              node.dispatchEvent(new window.MouseEvent("contextmenu",
                {bubbles:true,cancelable:true,button:2,clientX:210,clientY:160}));
              return document.querySelector('#card-menu:popover-open [data-action=sleep-site]');
            };
        """)
        wait(js, """targets().length===7 && !m.moving() && Array.from(gBrowser.tabs).every(
            t=>t.label==="Test" && !t.hasAttribute("busy"))""")
        js("""
            window.subject=targets().find(t=>t!==gBrowser.selectedTab && !m.mounted(t));
            window.other=Array.from(gBrowser.tabs).find(t=>m.sleepHost(t)==="localhost");
        """)
        assert js("return !!subject && !!other && !m.mounted(other) && !other.selected")
        assert js("return showChoice().textContent.includes('Never sleep this website')")
        js("document.querySelector('#card-menu [data-action=sleep-site]').click()")
        assert js("return m.keepsSiteAwake('127.0.0.1') && !m.keepsSiteAwake('localhost')")
        assert run(js, "return await m.sleepInactive(false, Date.now()+360000)") == 1
        wait(js, "other.hasAttribute('pending')")
        assert run(js, "return await m.sleepInactive(true)") == 0
        js("window.originalTab=gBrowser.selectedTab;window.previousCamera=m.camera();m.fitCanvas()")
        wait(js,"document.querySelector('#kivo-canvas-find')?.clientWidth")
        js("""document.querySelector('#kivo-canvas-find').click();
            const input=document.querySelector('#palette-query');
            input.value='localhost';input.dispatchEvent(new Event('input'))""")
        wait(js,"document.querySelectorAll('.palette-result').length===1 && document.querySelector('.palette-result[data-kind=Card]')")
        js("document.querySelector('.palette-result').click()")
        wait(js,"document.querySelector('.cg-found') && !document.querySelector('#card-palette:popover-open')")
        assert js("return other.hasAttribute('pending') && originalTab===gBrowser.selectedTab")
        js("m.restoreCamera(previousCamera)")
        wait(js,"!m.moving()")
        print("PASS Find on Canvas locates a sleeping site by URL without waking it")
        run(js, "await m.sleepBulkPage(subject)")
        assert js("return targets().every(t=>!t.hasAttribute('pending'))")
        run(js, "await m.togglePageSleep(subject)")
        wait(js, "subject.hasAttribute('pending')")
        assert js("return showChoice().textContent.includes('Allow sleep for this website')")
        js("document.querySelector('#card-menu [data-action=sleep-site]').click()")
        assert js("return !m.keepsSiteAwake('127.0.0.1')")
        js("showChoice().click()")
        wait(js, """m.sleepHost(subject)==='127.0.0.1' && !subject.hasAttribute('pending')
            && !subject.hasAttribute('busy')""")
        print("PASS exact host, timer, bulk sleep, explicit override and wake")
        js("m.togglePageSleep(other)")
        # During restore Gecko can clear pending before replacing about:blank.
        wait(js, """m.sleepHost(other)==='localhost' && !other.hasAttribute('pending')
            && !other.hasAttribute('busy')""")
        # A cross-Flow split keeps separate cards and sleep policies. Test
        # the shared tile menu by pairing two pages in the same Flow.
        js("m.insert(other,m.find(subject));m.join(other,subject,'Split')")
        assert js("return m.group(subject)?.pages.includes(other)")
        wait(js, """[...document.querySelectorAll('.nav-card')].some(b=>b.cardTab===subject)""")
        js("showChoice().click()")
        assert js("""return [...document.querySelectorAll('#card-menu [data-action=sleep-site]')]
            .map(b=>b.textContent).join(',')==='127.0.0.1Allow sleep,localhostNever sleep'""")
        js("document.getElementById('card-menu').hidePopover()")
        run(js, "await m.toggleTileSleep(subject)")
        wait(js, "other.hasAttribute('pending') && !subject.hasAttribute('pending')")
        print("PASS split card lists both hosts and sleeps only the unprotected page")
    with browser(profile) as js:
        assert js("return m.keepsSiteAwake('127.0.0.1')")
        js("""
            m.closeOverview();
            document.getElementById("card-settings").click();
            document.querySelector("#settings-general #sleep-exceptions summary").click();
        """)
        wait(js, "document.querySelector('#sleep-exceptions button').getClientRects().length")
        js("document.querySelector('#sleep-exceptions button').click()")
        assert js("""return !m.keepsSiteAwake('127.0.0.1') &&
            Services.prefs.getIntPref("cardbrowser.sleepMinutes")===5""")
        print("PASS restart, settings removal and unchanged five-minute timer")
        js("""
            document.getElementById("card-options").hidePopover();
            window.priv=window.OpenBrowserWindow({private:true});
        """)
        wait(js, "window.priv?.CardFlows?.ready")
        js("window.priv.CardFlows.setSiteAwake(null,'private.invalid',true)")
        assert js("""return window.priv.CardFlows.keepsSiteAwake('private.invalid') &&
            !m.keepsSiteAwake('private.invalid') &&
            !Services.prefs.getStringPref('cardbrowser.sleepExceptions').includes('private.invalid')""")
        js("window.priv.close()")
        print("PASS private window changes stay out of the saved list")
