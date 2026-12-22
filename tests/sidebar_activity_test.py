"""Keep sidebar activity and header position stable across Library modes."""
import sys, tempfile
from pathlib import Path
from storage_test import browser, demo, wait

if sys.platform=="darwin":
    demo.EXE=demo.ROOT/"Kivo.app/Contents/MacOS/Kivo"
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.navigation.behavior","Always open");\n'
demo.SITES=["about:blank"]
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as t,browser(Path(t)/"profile") as js:
    js("""m.closeOverview();
      window.q=s=>document.querySelector('#pins-sidebar '+s);
      window.coords=()=>['.side-heading strong','.kl-tabs'].map(s=>q(s).getBoundingClientRect().top);
      window.notice=document.createElement('div');
      notice.className='kl-notice kl-delivery kl-update';
      notice.textContent='Kivo update ready';
      window.restart=document.createElement('button');
      restart.textContent='Restart now';restart.onclick=()=>window.hit=true;
      notice.append(restart);
      m.library.addNotice(notice);
      window.visible=()=>{
        const r=restart.getBoundingClientRect();
        const footer=q('.kl-primary')||q('.side-footer');
        return restart.isConnected&&r.width>0&&r.bottom<=footer.getBoundingClientRect().top&&
          document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===restart;
      };""")
    wait(js,"q('.side-filter')&&visible()")
    assert js("""
      const button=document.getElementById('card-settings');
      const icon=getComputedStyle(button,'::before'), style=getComputedStyle(button);
      return !button.textContent && icon.maskImage.includes('/settings.svg') &&
        icon.width==='16px' && icon.height==='16px' &&
        style.alignItems==='center' && style.justifyContent==='center';
    """)
    start=js("return coords()")
    js("q('.kl-tabs button:last-child').click()")
    wait(js,"q('.kl-primary')&&m.library.expanded")
    for action in ["","q('.kl-switch').click()","m.library.open('Downloads')","q('.kl-tabs button:first-child').click()"]:
        if action:js(action)
        wait(js,"visible()")
        assert js("return coords()")==start,(start,js("return coords()"))
        if js("return m.library.active"):
            js("restart.click()")
            assert js("return hit")
    print("PASS sidebar header and actionable notice across Cards, Library and Show canvas",start)
