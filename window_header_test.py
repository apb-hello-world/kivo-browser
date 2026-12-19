"""Check the toolbar before a Ctrl+N window has activated any real page."""
from pathlib import Path
import tempfile, time
from storage_test import browser, demo, wait

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""window.resizeTo(1500,900);
            const t=m.flows[0].tabs[0];
            m.togglePin(t);m.toggleFavorite(t);
            window.two=window.OpenBrowserWindow()""")
        wait(js,"window.two?.CardFlows?.storageReady && window.two.document.querySelector('#fly .tile')")
        js("window.two.resizeTo(1500,900)")
        time.sleep(.8)
        def headers():
            return js("""return [window,window.two].map(w=>{
                const q=s=>w.document.querySelector(s), rect=s=>q(s).getBoundingClientRect();
                return {width:w.innerWidth, height:rect('#navigator-toolbox').height,
                    back:rect('#back-button').width,url:w.getComputedStyle(q('#urlbar-container')).opacity,
                    favorite:rect('#card-shortcuts button').width,
                    nav:rect('#nav-bar').top,flow:rect('#flow-dock').top};
            })""")
        def check():
            a,b=headers()
            print(a,b)
            assert b['width']>=850 and a['height']==b['height']
            assert b['url']=='0' and b['back']==0 and b['favorite']>0
            assert abs(b['nav']-b['flow'])<15
        check()
        js("window.two.document.querySelector('#fly .tile').click()")
        wait(js,"!window.two.document.querySelector('#fly')")
        time.sleep(.5)
        check()
        js("window.two.gURLBar.focus()")
        wait(js,"window.two.document.querySelector('#urlbar-container:focus-within')")
        assert headers()[1]['url']=='1'
        print("Address field still visible on focus")
        js("window.two.close()")
