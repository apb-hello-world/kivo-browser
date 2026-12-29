"""Check both layouts in a new window, then operate the active page toolbar."""
from pathlib import Path
import tempfile, time
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()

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
                    pins:rect('#pins-button').width,mode:w.document.documentElement.getAttribute("kivo-context"),
                    tools:q('#kivo-context')?.clientWidth,
                    nav:rect('#nav-bar').top,flow:rect('#flow-dock').top};
            })""")
        def check(unified=True):
            a,b=headers()
            print(a,b)
            assert b['width']>=850 and a['height']==b['height']
            if unified:
                assert b['pins']==0
                if b['mode']:
                    assert b['url']=='0' and b['back']==0 and b['tools']>0
                else:
                    assert b['url']=='1' and b['back']>0
                assert js("""return [window,window.two].every(w=>{
                    const q=s=>w.document.querySelector(s);
                    return q('#kivo-menu-button').clientWidth && !q('#TabsToolbar').clientHeight &&
                      (!w.document.documentElement.hasAttribute('customtitlebar') ||
                       q('#nav-bar .titlebar-buttonbox-container').getBoundingClientRect().width>0);
                })""")
            else:
                assert b['url']=='0' and b['back']==0 and b['pins']>0
                assert abs(b['nav']-b['flow'])<15
        check()
        wait(js,"window.two.document.querySelector('#kivo-view button[aria-pressed=true]')?.textContent==='Flows' && window.two.document.querySelector('#kivo-view button').clientWidth>0")
        js("window.two.document.querySelector('#kivo-view button:last-child').click()")
        wait(js,"!window.two.document.querySelector('#fly') && window.two.CardFlows.camera().zoom<1")
        js("window.two.document.querySelector('#kivo-view button:first-child').click()")
        wait(js,"window.two.document.querySelector('#fly .tile')")
        js("window.two.document.querySelector('#fly .tile').click()")
        wait(js,"!window.two.document.querySelector('#fly')")
        time.sleep(.5)
        check()
        js("window.two.gURLBar.focus()")
        wait(js,"window.two.document.querySelector('#urlbar-container:focus-within')")
        assert headers()[1]['url']=='1'
        print("Address field still visible on focus")
        js("""window.two.close();window.q=s=>document.querySelector(s);
            m.closeOverview();m.jumpCard(gBrowser.selectedTab)""")
        wait(js,"q('#kivo-more').clientWidth")
        wait(js,"q('.side-browser-tools #card-settings')?.clientWidth===36")
        js("q('#card-settings').click();q('[aria-controls=settings-appearance]').click()")
        wait(js,"q('#unified-toolbar').checked && q('#unified-toolbar').clientWidth")
        js("q('#unified-toolbar').click();q('#card-options').hidePopover();window.two=window.OpenBrowserWindow()")
        wait(js,"window.two?.CardFlows?.storageReady && window.two.document.querySelector('#fly .tile')")
        js("window.two.resizeTo(1500,900)")
        time.sleep(.8)
        check(False)
        js("Services.prefs.clearUserPref('cardbrowser.unifiedToolbar')")
        wait(js,"q('#kivo-more').clientWidth && q('#unified-toolbar').checked")
        check()
        js("window.two.close()")
        js("""window.views=()=>Array.from(q('#kivo-view').querySelectorAll('.view-switch button'));
              window.activeView=()=>views().filter(b=>b.ariaPressed==='true').map(b=>b.textContent).join()""")
        assert js("return views().map(b=>b.textContent)") == ["Flows","Page","Canvas"]
        wait(js,"activeView()==='Page'")
        js("views()[0].click()")
        wait(js,"q('#fly .tile') && activeView()==='Flows' && !q('#kivo-more').clientWidth")
        js("""window.search=q('#kivo-flows-tools input');
            window.findCards=term=>{search.value=term;search.dispatchEvent(new Event('input'))};
            search.focus();findCards('missing-title-578')""")
        wait(js,"q('#fly .no-results') && !q('#fly .tile').clientWidth")
        js("m.refreshOverview()")
        wait(js,"document.activeElement===search && q('#fly .no-results')")
        js("findCards('example.invalid')")
        wait(js,"!q('#fly .no-results') && q('#fly .tile:not([data-excluded])')?.clientWidth")
        js("""window.stackedMenu=id=>{
            const menu=q(id+':popover-open');
            if(!menu)return false;
            const rect=menu.getBoundingClientRect();
            const rows=[...menu.children].map(item=>item.getBoundingClientRect());
            return rows.length>=3 && rect.left>=0 && rect.right<=innerWidth &&
                rows.every((r,i)=>r.height>=30 && r.left===rows[0].left && r.width===rows[0].width &&
                    (!i || rows[i-1].bottom<r.top));
        };q('#kivo-flows-tools button').click()""")
        wait(js,"stackedMenu('#kivo-types') && document.activeElement.ariaPressed==='true'")
        js("q('#kivo-types button:nth-child(3)').click()")
        wait(js,"q('#fly .no-results')")
        js("search.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
        wait(js,"search.value==='' && q('#fly .tile').clientWidth && !q('#fly .no-results')")
        js("search.dispatchEvent(new KeyboardEvent('keydown',{key:'F8',code:'F8',bubbles:true}))")
        wait(js,"!q('#fly') && activeView()==='Page'")
        js("views()[0].click()")
        wait(js,"q('#fly .tile') && activeView()==='Flows'")
        js("q('#kivo-flows-tools button:last-child').click()")
        wait(js,"q('#fly-settings:popover-open')")
        js("q('#fly-settings').hidePopover();views()[0].click();views()[2].click()")
        wait(js,"!q('#fly') && activeView()==='Canvas' && m.camera().zoom<1")
        js("""window.tool=title=>q('#kivo-canvas-tools button[title="'+title+'"]');
              window.beforeScale=m.camera().zoom;tool("Zoom in").click()""")
        wait(js,"m.camera().zoom>beforeScale && q('#kivo-scale').textContent===Math.round(m.camera().zoom*100)+'%'")
        js("tool('Previous canvas view').click()")
        wait(js,"Math.abs(m.camera().zoom-beforeScale)<.0001")
        js("tool('Previous canvas view').click()")
        wait(js,"m.camera().zoom>beforeScale")
        js("tool('Zoom out').click()")
        wait(js,"Math.abs(m.camera().zoom-beforeScale)<.0001")
        js("""window.findOnBoard=()=>q('#kivo-canvas-find').click();
            window.findStart=m.camera();findOnBoard()""")
        wait(js,"q('#card-palette[data-canvas]:popover-open') && document.activeElement===q('#palette-query')")
        js("""const i=q('#palette-query');i.value='>auto-organize canvas';i.dispatchEvent(new Event('input'))""")
        wait(js,"!q('.palette-result') && q('#palette-results p')")
        js("""q('#palette-query').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))""")
        wait(js,"!q('#card-palette:popover-open') && document.activeElement===q('#kivo-canvas-find')")
        assert js("return ['x','y','zoom'].every(k=>findStart[k]===m.camera()[k])")
        js("findOnBoard();findOnBoard()")
        wait(js,"!q('#card-palette:popover-open')")
        js("m.openPalette()")
        wait(js,"q('#card-palette:not([data-canvas]):popover-open .palette-result[data-kind=Command]')")
        js("q('#card-palette').hidePopover()")
        print("PASS canvas search is local, Escape leaves the camera alone, Ctrl+K commands remain available")
        js("window.grid=tool('Snap to grid');window.prev=grid.ariaPressed;grid.click()")
        wait(js,"grid.ariaPressed!==prev && grid.ariaPressed===String(m.gridSnapping())")
        js("grid.click();tool('Canvas layout').click()")
        wait(js,"stackedMenu('#kivo-layout')")
        js("""window.pressMenu=key=>document.activeElement.dispatchEvent(
            new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
            pressMenu('End')""")
        wait(js,"document.activeElement===q('#kivo-layout button:last-child')")
        js("pressMenu('Escape')")
        wait(js,"!q('#kivo-layout:popover-open') && document.activeElement===tool('Canvas layout')")
        js("tool('Canvas layout').click();q('#kivo-layout button').click()")
        wait(js,"m.canUndoCanvas() && !tool('Undo last layout change').disabled")
        js("tool('Undo last layout change').click()")
        wait(js,"!m.canUndoCanvas() && tool('Undo last layout change').disabled")
        assert js("""const old=m.files.pick;
            try {
                let dest;
                m.files.pick=(images,point,source,flow)=>{if(!images && !source)dest=flow};
                tool('Add files…').click();
                return !!dest && dest===m.current();
            } finally {m.files.pick=old}""")
        js("tool('Zoom to fit workspace').click()")
        wait(js,"m.camera().zoom>0 && activeView()==='Canvas'")
        js("window.resizeTo(500,740)")
        wait(js,"innerWidth<650 && !tool('New note').clientWidth && tool('Canvas layout').clientWidth")
        js("tool('Canvas layout').click()")
        wait(js,"stackedMenu('#kivo-layout') && q('#kivo-layout').textContent.includes('Add files')")
        js("tool('Canvas layout').click()")
        wait(js,"!q('#kivo-layout:popover-open')")
        js("window.resizeTo(1500,900)")
        wait(js,"tool('New note').clientWidth && tool('Add files…').clientWidth")
        print("PASS toolbar menus, previous view, layout undo, file destination and compact actions")
        js("m.selectBranch(m.flows[0].tabs.slice(1,3))")
        wait(js,"q('#kivo-context #group-selection')?.clientWidth>0 && !q('#kivo-scale').clientWidth")
        js("window.resizeTo(960,740)")
        wait(js,"q('#group-selection')?.clientWidth>0 && !q('#kivo-context #canvas-selection') && q('#kivo-scale').clientWidth")
        js("m.clearCardSelection();window.resizeTo(1500,900)")
        wait(js,"innerWidth>=1480 && q('#kivo-scale').clientWidth")
        js("window.savedView=m.camera();m.picker.click()")
        wait(js,"q('#fly') && activeView()==='Flows'")
        js("views()[2].click()")
        wait(js,"!q('#fly') && activeView()==='Canvas'")
        assert js("return ['x','y','zoom'].every(k=>savedView[k]===m.camera()[k])")
        js("views()[0].click()")
        wait(js,"activeView()==='Flows'")
        js("views()[1].click()")
        wait(js,"!q('#fly') && activeView()==='Page' && q('#kivo-more').clientWidth")
        print("PASS Flows, Page and Canvas switch, including return to the saved canvas")
        js("""window.pin=q('#kivo-page-actions .card-pin');
              window.beforePin=m.isPinned(gBrowser.selectedTab);pin.click()""")
        wait(js,"m.isPinned(gBrowser.selectedTab)!==beforePin && pin.ariaPressed===String(!beforePin)")
        js("pin.click();q('#kivo-more').click()")
        wait(js,"q('#card-menu:popover-open [data-action=tools]')")
        js("q('#kivo-more').click()")
        wait(js,"!q('#card-menu:popover-open')")
        js("q('#kivo-split').click()")
        wait(js,"q('#card-menu:popover-open [data-action=partner]')")
        js("""q('#card-menu:popover-open [data-action=partner]').click();
              q('#card-menu:popover-open form').requestSubmit()""")
        wait(js,"q('#kivo-split').ariaPressed==='true'")
        js("q('#kivo-split').click()")
        wait(js,"q('#card-group-menu:popover-open .ungroup')")
        js("q('#card-group-menu .ungroup').click()")
        wait(js,"q('#kivo-split').ariaPressed==='false'")
        for width in (1400, 980, 850, 800, 600, 500):
            js(f"window.resizeTo({width},700)")
            time.sleep(.45)
            bounds=js("""const rect=s=>q(s).getBoundingClientRect();
                return [rect('#urlbar').width,rect('#urlbar-input').width,
                  rect('#kivo-more').right,rect('#kivo-view').left,
                  rect('#PanelUI-button').right,innerWidth]""")
            print(width,bounds)
            assert bounds[0]>90 and bounds[1]>0
            assert bounds[2]<=bounds[3] and bounds[4]<=bounds[5]
            assert js("""return views().length===3 && views().every(b=>{
                const r=b.getBoundingClientRect();
                return r.width>0 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            })"""),width
        print("Unified toolbar, live layout preference and split actions passed")
        # The footer widgets move back to the toolbar when folded. Verify the
        # URL still has room and the view switch cannot cover the editor.
        assert run(js, """const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
            const light=await AddonManager.getAddonByID('firefox-compact-light@mozilla.org');
            await light.enable();return light.isActive""")
        js("""m.current().accent='#230022';m.commitColors();
              gURLBar.inputField.blur();m.navigationActions.sidebar()""")
        wait(js,"q('#pins-sidebar').hidden && q('#urlbar-input').clientWidth>0")
        wait(js,"getComputedStyle(q('#urlbar-input')).color==='rgb(238, 244, 255)'")
        js("gURLBar.select()")
        wait(js,"q('#urlbar-input').clientWidth>innerWidth/2")
        assert js("""const input=q('#urlbar-input'), r=input.getBoundingClientRect();
            const v=q('#kivo-view').getBoundingClientRect(),x=v.left+v.width/2;
            return x<r.left || x>=r.right || input.contains(document.elementFromPoint(x,r.top+r.height/2))""")
        js("gURLBar.view.close();gURLBar.inputField.blur();window.resizeTo(1060,720);m.navigationActions.sidebar()")
        wait(js,"q('.side-browser-tools #card-settings')?.clientWidth===36")
        print("PASS light theme, compact folded toolbar and unobstructed address editing")
        if js("return Services.appinfo.OS==='WINNT'"):
            for folded in (False, True):
                if folded:
                    js("m.navigationActions.sidebar()")
                js("window.fullScreen=true")
                wait(js, "window.fullScreen && q('#pins-sidebar').hidden")
                js("window.fullScreen=false")
                wait(js, "!window.fullScreen && q('#pins-sidebar').hidden==="+str(folded).lower())
                wait(js, """(()=>{const menu=q('#PanelUI-menu-button'),r=menu.getBoundingClientRect();
                    return r.width>0 && menu.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()""")
            print("PASS fullscreen restores expanded and folded sidebar states")
        js("views()[2].click()")
        wait(js,"activeView()==='Canvas' && tool('New note')?.clientWidth")
        js("tool('New note').click()")
        wait(js,"q('#note-editor[open]')")
        js("""const title=q('#note-editor header input');title.value='Notes Probe';
            title.dispatchEvent(new Event('input'));q('.note-done').click()""")
        wait(js,"!q('#note-editor[open]')")
        js("m.openOverview()")
        wait(js,"q('#fly .flow-item')?.clientWidth")
        js("q('#fly .item-toggle').click()")
        wait(js,"!q('#fly .flow-item').clientWidth")
        js("findCards('probe')")
        wait(js,"q('#fly .flow-item').clientWidth && !q('#fly .tile').clientWidth")
        js("findCards('')")
        wait(js,"!q('#fly .flow-item').clientWidth")
        js("""findCards('probe');search.focus();
            search.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))""")
        wait(js,"!q('#fly')")
        print("PASS folded notes appear in search, reset preserves folding and Enter opens a match")
