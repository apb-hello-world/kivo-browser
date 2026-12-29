"""Check sidebar activity, Library layout and browser fullscreen transitions."""
import tempfile, time
from pathlib import Path
from storage_test import browser, demo, wait

demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.navigation.behavior","Always open");\n'
demo.PREFS+='user_pref("ui.prefersReducedMotion",0);\n'
demo.SITES=["about:blank"]
demo.use_staged_runtime()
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
        const limit=footer?footer.getBoundingClientRect().top:document.getElementById("pins-sidebar").getBoundingClientRect().bottom;
        return restart.isConnected&&r.width>0&&r.bottom<=limit&&
          document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===restart;
      };""")
    wait(js,"q('.side-filter')&&visible()")
    assert js("""return !!q('.side-heading #workspace-switch') && !!q('.side-heading #kivo-menu-button')
      && !!q('.side-heading #new-card') && !q('.side-footer') && !!q('.side-controls .side-filter')""")
    js("""window.alerts=[notice];
      for(const cls of ['kl-installed','kl-timed','mc-pending','kl-download']){
        const row=document.createElement('div');
        row.className='kl-notice '+cls;row.textContent=cls;
        alerts.push(row);m.library.addNotice(row);
      }
      window.timer=m.noticeTimer(alerts[2],30000,()=>{});
      window.stackNode=notice.parentNode;
      restart.focus();""")
    wait(js,"alerts.every(row=>!row.getAnimations().length)")
    js("""window.replays=0;
      window.countdown=alerts[2].querySelector('i').getAnimations()[0];
    """)
    for _ in range(24):
        js("m.refreshSidebar();window.replays+=alerts.filter(row=>row.getAnimations().length).length")
        time.sleep(.025)
    state=js("""return [replays,document.activeElement===restart,
      alerts.every(row=>row.isConnected&&row.parentNode===stackNode),
      countdown===alerts[2].querySelector('i').getAnimations()[0]]""")
    print("Sidebar redraws [replays, focus, rows, countdown]",state,flush=True)
    assert state==[0,True,True,True]
    js("timer.stop();alerts.slice(1).forEach(row=>row.remove())")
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

    js("""
        window.side = document.getElementById("pins-sidebar");
        window.edge = document.getElementById("pins-edge");
        window.dock = document.getElementById("cards-dock");
        window.behaviorKey = "cardbrowser.navigation.behavior";
    """)

    def fullscreen(enabled):
        js("window.BrowserCommands.fullScreen()")
        wait(js, f"window.fullScreen === {str(enabled).lower()}")
        js("m.updateNavigation()")

    mac = js("return Services.appinfo.OS==='Darwin'")
    for position in ("Left", "Right"):
        js(f"Services.prefs.setCharPref('cardbrowser.navigation.side', '{position}')")
        wait(js, "!side.hidden && !dock.hidden && dock.contains(side)")
        fullscreen(True)
        if mac:
            assert js("return !side.hidden && !dock.hidden && dock.contains(side) && !edge.hasAttribute('data-auto')")
            fullscreen(False)
            wait(js, "!side.hidden && !dock.hidden && dock.contains(side) && visible()")
            continue
        wait(js, "side.hidden && dock.hidden && !edge.hidden && edge.hasAttribute('data-auto')")
        assert js("return Services.prefs.getCharPref(behaviorKey)") == "Always open"
        assert js("return edge.dataset.side") == position
        js("edge.dispatchEvent(new window.PointerEvent('pointerenter'))")
        wait(js, "!side.hidden && dock.hidden && !dock.contains(side)")
        js("side.dispatchEvent(new window.PointerEvent('pointerleave'))")
        wait(js, "side.hidden && !edge.hidden")
        fullscreen(False)
        wait(js, "!side.hidden && !dock.hidden && dock.contains(side) && visible()")

    js("""window.toggleX=()=>document.getElementById('sidebar-button').getBoundingClientRect().left;
       window.originalX=toggleX();
       m.navigationActions.sidebar()""")
    wait(js,"side.hidden && toggleX()===originalX && document.querySelector('#kivo-lead #kivo-menu-button').clientWidth")
    js("document.getElementById('kivo-menu-button').click()")
    wait(js,"document.querySelector('#flow-dock:popover-open #workspace-switch')?.clientWidth")
    js("document.getElementById('kivo-menu-button').click()")
    wait(js,"!document.querySelector('#flow-dock:popover-open')")
    fullscreen(True)
    fullscreen(False)
    wait(js, "side.hidden && dock.hidden && !edge.hidden && !edge.hasAttribute('data-auto')")
    js("Services.prefs.setCharPref(behaviorKey, 'Shortcut')")
    fullscreen(True)
    assert js("return side.hidden && edge.hidden && dock.hidden")
    fullscreen(False)
    assert js("return side.hidden && edge.hidden && dock.hidden")
    print("PASS fullscreen sidebar, both edges, folded sidebar and shortcut mode")
