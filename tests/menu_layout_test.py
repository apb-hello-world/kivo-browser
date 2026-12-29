"""Check the desktop Kivo popovers and native New Card editor in a disposable window."""
from pathlib import Path
import sys, tempfile
from storage_test import browser, demo, wait

demo.use_staged_runtime()
demo.SITES = ["about:license", "about:robots", "about:mozilla"]

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        def press(*keys):
            js.call("WebDriver:PerformActions", actions=[dict(type="key",id="keyboard",actions=[
                dict(type=k,value=v) for k,seq in (("keyDown",keys),("keyUp",keys[::-1])) for v in seq])])

        js("""window.q=s=>document.querySelector(s);
            window.rect=s=>q(s).getBoundingClientRect();
            window.inside=s=>{const r=rect(s);return r.width>0 && r.height>0 &&
              r.left>=7 && r.top>=7 && r.right<=innerWidth-7 && r.bottom<=innerHeight-7};
            m.closeOverview();m.jumpCard(gBrowser.selectedTab);window.resizeTo(920,600)""")
        wait(js,"q('#kivo-more').clientWidth && q('.nav-card')")
        for right in (False,True):
            for bottom in (False,True):
                x="innerWidth-2" if right else "2"
                y="innerHeight-2" if bottom else "2"
                js(f"""q('.nav-card').dispatchEvent(new window.MouseEvent('contextmenu',
                    {{button:2,bubbles:true,cancelable:true,clientX:{x},clientY:{y}}}))""")
                wait(js,"inside('#card-menu:popover-open')")
                js("q('#card-menu:popover-open [data-action=layout]').click()")
                wait(js,"inside('#card-menu:popover-open') && q('#card-menu:popover-open .return')")
                js("q('#card-menu:popover-open').hidePopover()")
        js("q('#kivo-more').click()")
        wait(js,"inside('#card-menu:popover-open')")
        js("window.resizeTo(565,520)")
        wait(js,"innerWidth<650 && inside('#card-menu:popover-open')")
        js("q('#card-menu:popover-open').hidePopover();q('#kivo-menu-button').click()")
        wait(js,"inside('#flow-dock:popover-open') && rect('#flow-dock').top>=rect('#kivo-menu-button').bottom")
        js("q('#pins-button').click()")
        wait(js,"inside('#pinned-cards:popover-open')")
        js("q('#pinned-cards').hidePopover();q('.side-filter').click()")
        wait(js,"inside('#side-flow-menu:popover-open')")
        press("\ue015")
        assert js("return document.activeElement===q('#side-flow-menu button:nth-child(2)')")
        press("\ue00c")
        wait(js,"!q('#side-flow-menu:popover-open')")
        print("PASS viewport edges, resize, Pinned cards and Flow filter")
        js("""for(let i=0;i<20;i++)m.flows.push(m.make('A long Flow name for testing '+i));
            window.startTab=gBrowser.selectedTab;startTab.linkedBrowser.focus()""")
        press("\ue03d" if sys.platform=="darwin" else "\ue009","t")
        wait(js,"q('#urlbar-container[data-start]') && q('#card-destination') && gBrowser.selectedTab!==startTab")
        wait(js,"rect('#urlbar-input').width>130 && rect('#card-destination').top>=rect('#urlbar-input').bottom")
        js("q('#card-destination').click()")
        wait(js,"inside('#card-destinations:popover-open')")
        assert js("""const a=rect('#card-destination'),b=rect('#card-destinations');
            return (a.bottom<b.top||b.bottom<a.top) && q('#card-destinations').scrollHeight>b.height""")
        js("q('#card-destination').click()")
        wait(js,"!q('#card-destinations:popover-open')")
        js("q('#card-destination').click()")
        press("\ue00c")
        wait(js,"!q('#card-destinations:popover-open') && gBrowser.selectedTab!==startTab")
        press("k")
        press("i")
        wait(js,"gURLBar.inputField.value==='ki'")
        js("q('#card-destination').click()")
        press("\ue010")  # End
        wait(js,"q('#card-destinations [data-highlight]')?.title===m.flows.at(-1).name")
        press("\ue007")
        wait(js,"m.current()===m.flows.at(-1) && !q('#card-destinations:popover-open')")
        assert js("return gURLBar.inputField.value==='ki' && document.activeElement===gURLBar.inputField")
        print("PASS narrow Ctrl+T, second click, Escape, keyboard Flow change and retained typing")
