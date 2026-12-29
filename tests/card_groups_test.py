"""Exercise the actual canvas with Marionette mouse input and a disposable profile."""
from storage_test import demo, browser, run, wait
from pathlib import Path
import sys, tempfile, time

demo.use_staged_runtime()
demo.SITES=["https://example.invalid/"+str(i) for i in range(3)]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\nuser_pref("cardbrowser.gridSnap",false);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as t:
  profile=Path(t)/"profile"
  with browser(profile) as js:
    time.sleep(.7)
    js("""window.q=s=>document.querySelector(s);
      window.bar=()=>q('#canvas-selection');
      window.act=name=>[...bar().querySelectorAll('button')].find(b=>b.textContent.startsWith(name)).click();
      m.newNote();q('#note-editor').close()""")
    time.sleep(.3)
    run(js,"""await m.files.add([new window.File(['test'],'File.txt')],null);
      window.dest=m.make("Test flow");m.flows.push(dest);
      const cards=m.board();window.tabs=cards.map(b=>b.t);m.freezeLayout(cards);
      for(const [i,b] of cards.entries()){
        m.sizeCard(b.t,480,360);
        m.placeResizedCard({...b,x:400+i*600,y:400});
      }
      for(const [i,n] of m.noteBoxes().entries())Object.assign(n,{x:400+i*600,y:900,w:416,h:328});
      m.canvasItems.change();m.save();m.restoreCamera({x:0,y:0,zoom:.25});
      window.pos=()=>[...m.board(),...m.noteBoxes()].map(b=>[b.x,b.y]);
      return true""")
    wait(js,"q('.map-tile') && q('.canvas-file')")

    js("""window.cg=m.cardGroups;window.page=m.board()[0];window.note=m.noteBoxes()[0];
      window.flow=m.find(page.t);m.canvasItems.assign(note,flow);
      window.originXY=()=>gBrowser.tabpanels.getBoundingClientRect()""")
    x,y=js("return [Math.round(originXY().x),Math.round(originXY().y)]")
    js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
      actions=[dict(type="pointerMove",x=x+60,y=y+60),dict(type="pointerDown",button=0),
        dict(type="pointerMove",x=x+225,y=y+330,duration=160),dict(type="pointerUp",button=0)])])
    wait(js,"m.cardSelection().length===2")
    modifier=chr(0xe03d if sys.platform=="darwin" else 0xe009)
    js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
      dict(type="keyDown",value=modifier),dict(type="keyDown",value="g"),
      dict(type="keyUp",value="g"),dict(type="keyUp",value=modifier)])])
    wait(js,"q('.cg-editor[open]')")
    js("""q('.cg-editor input').value='Mockups';q('.cg-editor form').requestSubmit()""")
    time.sleep(.5)
    wait(js,"q('.cg-frame') && q('.cg-note')")
    assert js("""const folder=q('.cg-folder');
      const ink=sel=>getComputedStyle(folder.querySelector(sel)).color;
      return ink('.cg-note span')===ink('.cg-name span') &&
             ink('.side-link span')===ink('.cg-name span')"""), "Group labels must share their folder color"
    def capture(name):
        import os, base64
        if os.environ.get("KIVO_GROUP_SHOTS"):
            (demo.ROOT/("dist/groups-"+name+".png")).write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
    js(r"""note.body="# Checklist\n- [x] Research\n- [ ] Review **notes**";
      m.canvasItems.change();
      m.restoreCamera({x:150,y:130,zoom:.32})""")
    wait(js,"q('.map-tile img') && q('.canvas-note[data-excerpt] .note-markdown h1')")
    assert js("return q('.canvas-note[data-excerpt] .note-markdown').inert")
    capture("expanded")
    js("m.restoreCamera({x:0,y:0,zoom:.25})")
    assert js("""const folder=q('.cg-folder'),head=folder.previousElementSibling;
      const box=(el,s)=>el.querySelector(s).getBoundingClientRect();
      const center=r=>r.left+r.width/2;
      return Math.abs(box(head,'.side-flow small').right-box(folder,'.cg-row small').right)<1 &&
        Math.abs(center(box(head,'.side-flow-add'))-center(box(folder,'[data-cmd=more]')))<1 &&
        center(box(folder,'[aria-expanded]'))>box(head,'.side-flow').left+28""")
    js("""window.startCam=m.camera();q('.cg-title [data-cmd=more]').click()""")
    wait(js,"q('#cg-menu:popover-open button')")
    wait(js,"""(()=>{const buttons=[...q('#cg-menu').querySelectorAll('button')];
      const rows=buttons.map(b=>b.getBoundingClientRect());
      return rows.length===14 && buttons.every(b=>b.querySelector('svg')) &&
        rows.every((r,i)=>r.width>200 && (!i||r.top>=rows[i-1].bottom-.01))})()""")
    capture("menu")
    js("""q('#cg-menu').hidePopover();
      window.above=m.board().find(b=>b.t===tabs[2]);
      m.placeResizedCard({...above,x:400,y:400-above.h-80});
      note.x=2400;m.canvasItems.change()""")
    for z in [.05,.10,.25,.35,.65,1]:
        js(f"m.restoreCamera({{x:250,y:180,zoom:{z}}})")
        time.sleep(.18)
        assert js("""const r=q('.cg-frame').getBoundingClientRect(), view=m.camera();
          const top=gBrowser.tabpanels.getBoundingClientRect().top+(400-view.y)*view.zoom;
          return [...q('.cg-title').children].every(n=>{
            const b=n.getBoundingClientRect();
            return !b.width||b.top>=r.top&&b.bottom<=top&&b.left>=r.left&&b.right<=r.right;
          })"""),z
        assert js("""const f=q('.cg-frame').getBoundingClientRect(),v=m.camera(),deck=gBrowser.tabpanels.getBoundingClientRect();
          const cards=cg.frames[0].list;
          return cards.every(b=>deck.left+(b.x-v.x)*v.zoom-f.left>=9 &&
            f.right-deck.left-(b.x+b.w-v.x)*v.zoom>=9 &&
            f.bottom-deck.top-(b.y+b.h-v.y)*v.zoom>=9)"""),z
        if z==.25:
            a,b=js("""const t=q('.cg-title'),r=t.getBoundingClientRect();
              window.headerRect=[r.x,r.y,r.width,r.height];
              return [Math.round(r.left+25),Math.round(r.top+r.height/2)]""")
            js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
              actions=[dict(type="pointerMove",x=a,y=b)])])
            wait(js,"q('.cg-title:hover')")
            assert js("""const t=q('.cg-title'),r=t.getBoundingClientRect();
              return headerRect.join()===[r.x,r.y,r.width,r.height].join()&&
                getComputedStyle(t).backgroundColor==='rgba(0, 0, 0, 0)' &&
                getComputedStyle(q('.cg-frame')).backgroundImage.includes('gradient')""")
            capture("quarter")
    js("""m.placeResizedCard(above);note.x=400;m.canvasItems.change();
      m.restoreCamera({x:0,y:0,zoom:.65})""")
    time.sleep(.25)
    def pointer(actions):
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=actions)])
    pointer([dict(type="pointerMove",x=x+85,y=y+420),dict(type="pointerDown",button=1),
             dict(type="pointerMove",x=x+85,y=y+190,duration=180)])
    time.sleep(.15)
    assert js("""const wrap=q('.cg-layer').getBoundingClientRect(), frame=q('.cg-frame').getBoundingClientRect();
      return wrap.bottom>=gBrowser.tabpanels.getBoundingClientRect().bottom-1 &&
        frame.bottom<wrap.bottom && frame.bottom>wrap.bottom-195""")
    capture("panning")
    pointer([dict(type="pointerUp",button=1)])
    js("m.restoreCamera({...startCam,zoom:.25})")
    time.sleep(.25)
    js("window.oldPos=pos();q('.cg-row [data-cmd=down]').click()")
    wait(js,"!q('.cg-note') && !cg.hidden(note)")
    js("q('.cg-title [data-cmd=fold]').click()")
    wait(js,"cg.hidden(note)&&cg.hidden(page.t)&&q('.cg-face')")
    assert js("return cg.frames.length===1&&cg.frames[0].list.length===2&&JSON.stringify(oldPos)===JSON.stringify(pos())")
    time.sleep(.32)
    capture("stack")
    assert js("return q('.cg-count').textContent==='2 cards' && !q('.cg-list').offsetHeight")
    def drag(selector,dx,dy):
        x,y=js("""const r=q('"""+selector+"""').getBoundingClientRect();
          return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]""")
        js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",
            parameters={"pointerType":"mouse"},actions=[
              dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),
              dict(type="pointerMove",x=x+dx,y=y+dy,duration=180),dict(type="pointerUp",button=0)])])
        time.sleep(.35)
    assert js("return q('.cg-frame').querySelectorAll('[data-cmd=expand]').length===1")
    drag('.cg-frame .note-grip[data-side=se]',54,35)
    assert js("""const r=cg.frames[0];return r.w>1060&&r.h>800&&JSON.stringify(oldPos)===JSON.stringify(pos())""")
    capture("resized")
    x,y,dx=js("""Services.prefs.setBoolPref("cardbrowser.gridSnap",true);
      const a=q('.cg-face').getBoundingClientRect(),b=cg.frames[0];
      const other=m.board().find(v=>v.t===tabs[1]);
      return [Math.round(a.left+a.width/2),Math.round(a.top+a.height/2),Math.round((other.x-b.x)*m.camera().zoom)]""")
    pointer([dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),
             dict(type="pointerMove",x=x+dx,y=y+36,duration=180)])
    assert js("return !q('.canvas-guides').hidden && !q('.canvas-guides').firstChild.hidden")
    capture("snap")
    pointer([dict(type="pointerUp",button=0)])
    assert js("Services.prefs.setBoolPref('cardbrowser.gridSnap',false);return q('.canvas-guides').hidden")
    time.sleep(.3)
    assert js("""const delta=pos().map(([x,y],i)=>[x-oldPos[i][0],y-oldPos[i][1]]);
      return delta[0][0]>0&&delta[0][1]>0&&delta[0].join()===delta[3].join()&&!delta[1][0]"""),js("return [pos(),oldPos]")

    # Locating a match must preserve the folded stack, selected tab and layout.
    js("""window.cam=m.camera();window.originalTab=gBrowser.selectedTab;window.foundPos=pos();
        window.locateItem=(query,type)=>{
          q('#kivo-canvas-find').click();
          const i=q('#palette-query');i.value=query;i.dispatchEvent(new Event('input'));
          if(type)Array.from(document.querySelectorAll('.palette-filters button')).find(b=>b.textContent===type).click();
        };
        window.atTarget=b=>{
          const v=m.camera(),d=gBrowser.tabpanels;
          return Math.abs((b.x+b.w/2-v.x)*v.zoom-d.clientWidth/2)<2 &&
            Math.abs((b.y+b.h/2-v.y)*v.zoom-d.clientHeight/2)<2;
        };
        window.prevCanvas=()=>q('#kivo-canvas-tools button[title="Previous canvas view"]').click();
        locateItem('Mockups','Groups')""")
    wait(js,"q('#card-palette[data-canvas]:popover-open .palette-result[data-kind=Group]')")
    js("q('.palette-result').click()")
    wait(js,"q('.cg-found') && cg.frames[0].fold && atTarget(cg.frames[0]) && !cg.focused")
    js("prevCanvas()")
    wait(js,"m.camera().zoom===cam.zoom")
    js("locateItem('Research','Notes')")
    wait(js,"q('.palette-result[data-kind=Note]')")
    js("q('#palette-query').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))")
    wait(js,"cg.focused?.fold && !cg.hidden(note) && atTarget(note) && !q('#note-editor[open]')")
    js("prevCanvas()")
    wait(js,"!cg.focused && cg.hidden(note) && ['x','y','zoom'].every(k=>cam[k]===m.camera()[k])")
    js("locateItem('File.txt','Files')")
    wait(js,"q('.palette-result[data-kind=File]')")
    js("q('.palette-result').click()")
    wait(js,"atTarget(m.noteBoxes().find(n=>n.asset)) && !q('dialog[open]')")
    assert js("return gBrowser.selectedTab===originalTab && JSON.stringify(foundPos)===JSON.stringify(pos())")
    js("prevCanvas()")
    wait(js,"['x','y','zoom'].every(k=>cam[k]===m.camera()[k])")
    print('PASS Find on Canvas centers stacks, folded notes and files without changing layout')
    js("window.cam=m.camera();q('.cg-name').click()")
    wait(js,"cg.focused && !cg.hidden(note)&&cg.hidden(tabs[1])")
    assert js("return !q('.cg-explanation')")
    js("q('#cg-back').click()")
    wait(js,"!cg.focused&&cg.hidden(note)")
    assert js("return Math.abs(cam.x-m.camera().x)<1&&Math.abs(cam.y-m.camera().y)<1&&cam.zoom===m.camera().zoom")
    js("q('.cg-row [data-cmd=right]').click();m.save()")
    wait(js,"q('.cg-note')&&cg.hidden(note)")
    # The group's expanded page would overlap tabs[1] after the snap above.
    # Jumping from the folder must use temporary focus, even on a second jump.
    js("q('.cg-note').click()")
    wait(js,"cg.focused && cg.focused.fold && !cg.hidden(note) && cg.hidden(tabs[1])")
    js("m.jumpNote(note)")
    assert js("return !!cg.focused && cg.focused.fold")
    js("q('#cg-back').click()")
    wait(js,"!cg.focused && cg.hidden(note) && !cg.hidden(tabs[1])")
    js("cg.reveal(page.t)")
    wait(js,"cg.focused && cg.focused.fold && !cg.hidden(page.t)")
    js("cg.exit()")
    wait(js,"!cg.focused && cg.hidden(page.t)")
    time.sleep(1)
  with browser(profile,purge=False,urls=[]) as js:
    js("window.q=s=>document.querySelector(s);m.restoreCamera({x:0,y:0,zoom:.25})")
    wait(js,"q('.cg-frame[data-fold]')&&q('.cg-note')")
    assert js("return m.cardGroups.frames[0].list.length===2 && m.cardGroups.frames[0].w>420")
    js("""window.zoomStack=dy=>{
        const t=q('.cg-frame'),r=t.getBoundingClientRect();
        t.dispatchEvent(new WheelEvent("wheel",{bubbles:true,cancelable:true,altKey:!t.hasAttribute("data-fold"),deltaMode:1,deltaY:dy,
          clientX:r.x+40,clientY:r.y+40}));
      };zoomStack(-3)""")
    wait(js,"m.camera().zoom>.25 && m.camera().zoom<1 && q('.cg-frame[data-fold]')")
    js("zoomStack(3)")
    wait(js,"Math.abs(m.camera().zoom-.25)<.001 && q('.cg-frame[data-fold]')")
    js("m.restoreCamera({x:190,y:250,zoom:1})")
    time.sleep(.3)
    js("zoomStack(-3)")
    wait(js,"q('.cg-frame[data-detail]') && Math.abs(m.camera().x-m.cardGroups.frames[0].x)<1")
    assert js("return document.querySelectorAll('.cg-member').length===2")
    time.sleep(.4)
    js("zoomStack(-3)")
    wait(js,"q('.cg-frame[data-full]')")
    capture("full")
    js("q('.cg-title [data-cmd=search]').click()")
    wait(js,"q('#cg-search input')===document.activeElement")
    js("""window.filterGroup=value=>{
      const input=q('#cg-search input');input.value=value;input.dispatchEvent(new Event('input'));
      return document.querySelectorAll('#cg-search button:not([hidden])').length;
    }""")
    assert js("return filterGroup('EXAMPLE.INVALID/')===1 && filterGroup('no matches here')===0")
    js("q('#cg-search').hidePopover()")
    for i in [2,1]:
        js(f"q('.cg-member:nth-child({i})').click()")
        wait(js,"!q('.cg-frame').offsetHeight")
        time.sleep(.35)
        js("q('.view-switch button:last-child').click()")
        wait(js,"q('.cg-frame[data-full]')?.offsetHeight && m.cardGroups.frames[0]?.g.fold")

    time.sleep(.4)
    js("zoomStack(3)")
    wait(js,"q('.cg-frame[data-fold]:not([data-full])')")
    js("q('.cg-title [data-cmd=expand]').click()")
    wait(js,"!m.cardGroups.hidden(m.noteBoxes()[0])")
    def check_notice():
        wait(js,"q('.cg-explanation')?.offsetHeight")
        time.sleep(.4)
        capture("explain")
        js("q('.cg-explanation input').click();q('.cg-explanation button').click()")
        assert js("return !q('.cg-explanation')&&Services.prefs.getBoolPref('kivo.groups.hideFocusExplanation')")
    checked_notice=js("return !!m.cardGroups.focused")
    if checked_notice:
        check_notice()
    js("""window.groupMenu=title=>{
        q('.cg-title [data-cmd=more]').click();
        [...q('#cg-menu:popover-open').querySelectorAll('button')].find(b=>b.textContent.startsWith(title)).click();
      };groupMenu('Move group');
      [...q('#cg-destinations').querySelectorAll('button')].find(b=>b.textContent==='Test flow').click()""")
    wait(js,"m.flows.find(f=>f.name==='Test flow').cardGroups?.length && m.cardGroups.frames[0].list.length===2")
    js("q('.kivo-undo-action').click()")
    wait(js,"!m.flows.find(f=>f.name==='Test flow').cardGroups?.length && q('.cg-frame')?.group===m.cardGroups.frames[0]?.g && m.cardGroups.frames[0].list.length===2")
    js("groupMenu('Ungroup')")
    wait(js,"!q('.cg-frame')&&!q('.cg-folder')")
    js("""window.dest=m.flows.find(f=>f.name==='Test flow');
      window.note=m.noteBoxes()[0];m.canvasItems.assign(note,dest);
      m.cardGroups.create([m.board()[0],{t:note,item:true}])""")
    assert js("return q('.cg-editor .primary').disabled")
    js("""const field=q('#cg-destination');field.value=dest.id;field.dispatchEvent(new Event('change'));
      q('.cg-editor form').requestSubmit()""")
    wait(js,"dest.cardGroups?.length&&m.cardGroups.frames[0]?.list.length===2")
    wait(js,"q('.cg-frame')?.group===dest.cardGroups[0] && !q('#cg-editor[open]') && !q('#cg-menu')")
    js("groupMenu('Open group in Float')")
    wait(js,"[...m.floatViews].at(-1)?.document.querySelectorAll('.float-tile').length===2")
    js("[...m.floatViews].at(-1).close()")
    wait(js,"!m.floatViews.size")
    js("m.restoreCamera({x:0,y:0,zoom:.25})")
    wait(js,"q('.cg-frame')?.offsetWidth<200")
    time.sleep(.4)
    js("window.oldFrame=m.cardGroups.frames[0]")
    drag('.cg-frame .note-grip[data-side=se]',42,35)
    wait(js,"dest.cardGroups[0].area?.w>oldFrame.w&&dest.cardGroups[0].area?.h>oldFrame.h")
    js("groupMenu('Fit frame to contents')")
    wait(js,"!dest.cardGroups[0].area")
    def drag_note(target):
        x,y=js("""const n=[...document.querySelectorAll('.canvas-note')].find(n=>n.note===note);
          n.id='sample-note';
          const a=n.querySelector('header').getBoundingClientRect();
          const b=q('"""+target+"""').getBoundingClientRect();
          return [Math.round(b.x+b.width/2-a.x-a.width/2),Math.round(b.y+b.height/2-a.y-a.height/2)]""")
        drag('#sample-note header',x,y)
    drag_note('.side-flow-heading:has(+ .cg-folder) .side-flow')
    wait(js,"!m.cardGroups.groupOf(note)")
    drag_note('.cg-name')
    wait(js,"m.cardGroups.groupOf(note)===dest.cardGroups[0]")
    js("""const g=dest.cardGroups[0];
      for(let i=1;i<=10;i++){
        const n=m.newNote(null,null,dest,{floating:true});
        n.title="Research "+i;g.ids.push("n:"+n.id);
      }
      g.stack={x:0,y:0,w:1060,h:800};g.fold=g.side=true;
      m.canvasItems.change();m.save();m.refreshSidebar();m.redrawBoard()""")
    wait(js,"q('.cg-frame[data-fold]')")
    js("""window.zoomGrid=z=>{const r=m.cardGroups.frames[0];
      m.restoreCamera({x:r.x-60,y:r.y-65,zoom:z})};zoomGrid(.25)""")
    wait(js,"q('.cg-face').offsetHeight && q('.cg-count').textContent==='12 cards'")
    capture("overview")
    js("zoomGrid(.35)")
    wait(js,"document.querySelectorAll('.cg-member').length===12")
    js("window.originalIds=dest.cardGroups[0].ids.slice()")
    drag('.cg-member',0,103)
    wait(js,"dest.cardGroups[0].ids[2]===originalIds[0]")
    assert js("return q('.cg-member').source===m.cardGroups.frames[0].list[0].t")
    js("q('.cg-title [data-cmd=search]').click()")
    wait(js,"q('#cg-search input')===document.activeElement")
    assert js("return filterGroup('RESEARCH 10')===1")
    capture("search")
    js("q('#cg-search').hidePopover()")
    assert js("""const l=q('.cg-list');window.firstRow=l.firstChild;l.scrollTop=96;
      return l.scrollTop===96 && l.lastChild.firstChild.textContent==='12'""")
    time.sleep(.3)
    capture("list")
    js("zoomGrid(.5)")
    wait(js,"q('.cg-frame').offsetWidth===525")
    assert js("return firstRow===q('.cg-member') && q('.cg-list').scrollTop===96")
    js("zoomGrid(1)")
    wait(js,"q('.cg-list').scrollHeight===q('.cg-list').clientHeight")
    assert js("return !!q('.cg-frame[data-fold]')")
    js("gBrowser.tabpanels.setAttribute('peeking','')")
    assert js("return getComputedStyle(q('.cg-frame')).visibility==='hidden'")
    js("gBrowser.tabpanels.removeAttribute('peeking')")
    assert js("return getComputedStyle(q('.cg-frame')).visibility==='visible'")
    js("zoomGrid(.5)")
    wait(js,"q('.cg-frame').offsetWidth===525")
    drag('.cg-frame .note-grip[data-side=se]',-240,-190)
    wait(js,"dest.cardGroups[0].stack.w===620 && dest.cardGroups[0].stack.h===440")
    js("zoomGrid(m.minimumZoom)")
    wait(js,"q('.cg-frame').offsetWidth<=Math.round(620*m.minimumZoom)")
    assert js("""const c=q('.cg-count').getBoundingClientRect(),r=q('.cg-frame').getBoundingClientRect();
      return c.top>=r.top && c.bottom<=r.bottom && c.width>0""")
    capture("minimum")
    assert js("return q('.cg-frame .note-grip[data-side=se]').getBoundingClientRect().width>0")
    js("""window.loose=m.board().find(b=>m.find(b.t)!==dest).t;
      if(!m.isPinned(loose))m.togglePin(loose);
      zoomGrid(.25);m.refreshSidebar()""")
    wait(js,"q('#pins-sidebar .pins-grid button') && q('.cg-pinned') && q('.cg-frame:not(.cg-pinned) .cg-face').offsetWidth>120")
    wait(js,"m.cardGroups.hidden(loose) && q('.qa-tip:popover-open')")
    capture("firstpin")
    js("q('.qa-tip button:last-child').click()")
    wait(js,"q('.cg-pinned[data-full] .qa-toggle[aria-checked=false]')")
    js("q('.qa-toggle').click()")
    wait(js,"!m.cardGroups.hidden(loose) && q('.qa-toggle[aria-checked=true]')")
    js("q('.cg-pinned [data-cmd=back]').click()")
    wait(js,"!q('.cg-pinned[data-full]') && !q('.qa-tip')")
    time.sleep(.35)
    js("""m.clearCardSelection();
      window.layoutPair=()=>m.cardGroups.frames.map(r=>[r.x,r.y]);
      const a=m.cardGroups.frames[0];
      window.originalLoose=m.board().find(b=>b.t===loose);
      m.moveBoxes([{...originalLoose,x:a.x+2000,y:a.y+1500}]);
      Object.assign(m.activeSpace().quickAccess,{x:a.x+a.w+80,y:a.y,w:620,h:440});
      zoomGrid(.25);m.redrawBoard()""")
    wait(js,"layoutPair()[1][0]-layoutPair()[0][0]===700")
    time.sleep(.35)
    x,y=js("const r=gBrowser.tabpanels.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y)]")
    js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
      actions=[dict(type="pointerMove",x=x+6,y=y+7),dict(type="pointerDown",button=0),
        dict(type="pointerMove",x=x+230,y=y+48,duration=160),dict(type="pointerUp",button=0)])])
    wait(js,"document.querySelectorAll('.cg-frame[data-picked]').length===2")
    assert js("return !m.itemPicked(loose)")
    js("window.pairBefore=layoutPair();window.linkBefore=m.board().find(b=>b.t===loose)")
    drag('.cg-pinned .cg-face',25,30)
    wait(js,"layoutPair()[0][1]>pairBefore[0][1] && layoutPair()[1][1]===layoutPair()[0][1]")
    assert js("const b=m.board().find(b=>b.t===loose);return b.x===linkBefore.x&&b.y===linkBefore.y")
    js("m.undoCanvas();m.clearCardSelection();m.redrawBoard()")
    wait(js,"JSON.stringify(layoutPair())===JSON.stringify(pairBefore)")
    js("m.moveBoxes([originalLoose])")
    print("PASS marquee and joint Pinned/group drag, original shortcut and undo")
    def drag_pin(selector):
        dx,dy=js("""const pin=[...document.querySelectorAll('#pins-sidebar .pins-grid button')].find(b=>b.cardTab===loose);
          pin.id='test-pin';
          const a=pin.getBoundingClientRect(),b=q('"""+selector+"""').getBoundingClientRect();
          return [Math.round(b.x+b.width/2-a.x-a.width/2),Math.round(b.y+b.height/2-a.y-a.height/2)]""")
        drag('#test-pin',dx,dy)
    drag_pin('.cg-frame:not(.cg-pinned) .cg-face')
    wait(js,"m.isPinned(loose)&&m.find(loose)===dest&&m.cardGroups.groupOf(loose)===dest.cardGroups[0]")
    assert js("return !!q('#pins-sidebar .pins-grid button').style.getPropertyValue('--pin-group')")
    drag_pin('.side-flow-heading:has(+ .cg-folder) .side-flow')
    wait(js,"m.isPinned(loose)&&!m.cardGroups.groupOf(loose)")
    drag_pin('.cg-name')
    wait(js,"m.isPinned(loose)&&m.cardGroups.groupOf(loose)===dest.cardGroups[0]")
    js("""window.nextPage=m.board().find(b=>m.find(b.t)!==dest).t;
      const r=m.cardGroups.frames[0];
      Object.assign(m.activeSpace().quickAccess,{x:r.x-1800,y:r.y-1500});
      m.placeResizedCard({...m.board().find(b=>b.t===nextPage),x:r.x+1600,y:r.y+100});
      m.restoreCamera({x:r.x-150,y:r.y-100,zoom:.2})""")
    wait(js,"[...document.querySelectorAll('.sleep-card')].some(n=>n.cardTab===nextPage)")
    def drag_page(target):
        x,y=js("""const source=[...document.querySelectorAll('.sleep-card')].find(n=>n.cardTab===nextPage);
          source.id='card-drag-test';
          const a=source.getBoundingClientRect(),b=q('"""+target+"""').getBoundingClientRect();
          return [Math.round(b.x+b.width/2-a.x-a.width/2),Math.round(b.y+b.height/2-a.y-a.height/2)]""")
        drag('#card-drag-test',x,y)
    time.sleep(.4)
    capture("beforepin")
    drag_page('#pins-sidebar .pins-grid')
    wait(js,"m.isPinned(nextPage) && m.cardGroups.hidden(nextPage)")
    assert not js("return !!q('.qa-tip')")
    js("m.cardGroups.setPinVisible(nextPage,true)")
    wait(js,"!m.cardGroups.hidden(nextPage)")
    js("""const r=m.cardGroups.frames[0];
      window.savedCam=m.camera();
      window.unrelated=m.board().find(b=>b.t===nextPage);
      m.placeResizedCard({...unrelated,x:r.list[0].x,y:r.list[0].y});
      q('.cg-title [data-cmd=expand]').click()""")
    wait(js,"m.cardGroups.focused===dest.cardGroups[0]&&m.cardGroups.hidden(nextPage)")
    if not checked_notice:
        check_notice()
    else:
        assert js("return !q('.cg-explanation')")
    js("q('.cg-title [data-cmd=fold]').click()")
    wait(js,"!m.cardGroups.focused&&q('.cg-frame[data-fold]')&&m.camera().zoom===savedCam.zoom")
    js("""const group=dest.cardGroups[0],members=m.cardGroups.boxes(group);
      const right=Math.max(...members.map(b=>b.x+b.w));
      for(const b of m.board())if(m.cardGroups.groupOf(b.t)!==group)
        m.placeResizedCard({...b,x:right+500,y:members[0].y});
      for(const n of m.noteBoxes())if(m.cardGroups.groupOf(n)!==group)n.x=right+1800;
      m.canvasItems.change();
      q('.cg-title [data-cmd=expand]').click()""")
    wait(js,"!m.cardGroups.focused&&q('.cg-frame:not([data-fold])')")
    js("""const b=m.board().find(b=>b.t===nextPage),r=m.cardGroups.frames[0];
      m.restoreCamera({x:r.x-80,y:r.y-80,zoom:Math.min(.2,850/(b.x+b.w-r.x),1100/r.h)})""")
    time.sleep(.3)
    capture("preexpanded")
    drag_page('.cg-frame')
    wait(js,"m.cardGroups.groupOf(nextPage)===dest.cardGroups[0] && m.isPinned(nextPage)")
    js("q('.cg-title [data-cmd=fold]').click()")
    wait(js,"q('.cg-frame[data-fold]')")
    js("zoomGrid(.5)")
    wait(js,"q('.cg-frame[data-detail]')")
    time.sleep(.4)
    js("window.extracted=q('.cg-member').source")
    drag('.cg-member',290,0)
    wait(js,"!m.cardGroups.groupOf(extracted)&&m.cardGroups.frames[0].list.length===13")
    js("""q('.cg-title [data-cmd=expand]').click()""")
    wait(js,"q('.cg-frame:not([data-fold])')")
    js("""const b=m.board().find(b=>b.t===nextPage);
      m.restoreCamera({x:b.x-150,y:b.y-150,zoom:.25})""")
    time.sleep(.45)
    x,y=js("""const r=[...document.querySelectorAll('.sleep-card')].find(n=>n.cardTab===nextPage).getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]""")
    pointer([dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),
             dict(type="pointerMove",x=x+30,y=y,duration=120)])
    js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
      dict(type="keyDown",value=chr(0xe008))])])
    pointer([dict(type="pointerMove",x=x+235,y=y,duration=150),dict(type="pointerUp",button=0)])
    js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
      dict(type="keyUp",value=chr(0xe008))])])
    wait(js,"!m.cardGroups.groupOf(nextPage)&&m.isPinned(nextPage)&&m.find(nextPage)===dest")
    js("""const b=m.board().find(b=>b.t===loose);
      m.restoreCamera({x:b.x-150,y:b.y-150,zoom:.25})""")
    time.sleep(.4)
    x,y=js("""const r=[...document.querySelectorAll('.sleep-card')].find(n=>n.cardTab===loose).getBoundingClientRect();
      return [Math.round(r.x+r.width/2),Math.round(r.y+r.height/2)]""")
    js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
      dict(type="keyDown",value=chr(0xe008))])])
    pointer([dict(type="pointerMove",x=x,y=y),dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])
    assert js("return m.cardSelection().some(b=>b.t===loose)&&!!m.cardGroups.groupOf(loose)")
    pointer([dict(type="pointerDown",button=0),dict(type="pointerMove",x=x+235,y=y,duration=150),dict(type="pointerUp",button=0)])
    js.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
      dict(type="keyUp",value=chr(0xe008))])])
    wait(js,"!m.cardGroups.groupOf(loose)&&m.isPinned(loose)&&m.find(loose)===dest")
    js("q('.qa-manage').click()")
    wait(js,"q('.cg-pinned[data-full] .qa-toggle')")
    capture("quick")
    js("""window.shortcut=m.workspacePins()[0];window.beforePin=m.board().find(b=>b.t===shortcut);
      q('.qa-toggle').click()""")
    wait(js,"m.cardGroups.hidden(shortcut)&&q('.qa-toggle').getAttribute('aria-checked')==='false'")
    js("q('.cg-pinned [data-cmd=back]').click()")
    wait(js,"!q('.cg-pinned[data-full]')&&m.cardGroups.hidden(shortcut)")
    js("""q('#kivo-canvas-find').click();
      const query=q('#palette-query');query.value='Pinned';query.dispatchEvent(new Event('input'))""")
    wait(js,"q('#card-palette:popover-open .palette-result[data-kind=Group]')")
    js("q('.palette-result[data-kind=Group]').click()")
    wait(js,"q('.cg-found') && m.cardGroups.hidden(shortcut) && !q('.cg-pinned[data-full]')")
    assert js("""const r=m.cardGroups.frames.find(b=>b.g.space),v=m.camera();
        return Math.abs((r.x+r.w/2-v.x)*v.zoom-gBrowser.tabpanels.clientWidth/2)<1""")
    js("""const r=m.cardGroups.frames.find(b=>b.g.space);
      m.restoreCamera({zoom:.52,x:r.x-120,y:r.y-120})""")
    wait(js,"q('.cg-pinned[data-detail]:not([data-full]) .qa-unpin')?.offsetHeight")
    time.sleep(.45)
    capture("quickcard")
    js("q('.qa-unpin').click()")
    wait(js,"!m.isPinned(shortcut)&&!m.cardGroups.hidden(shortcut)")
    assert js("const b=m.board().find(b=>b.t===shortcut);return b.x===beforePin.x&&b.y===beforePin.y")
    print('PASS Quick access, canvas visibility and unpin in place')
    print('PASS crowded expansion, Shift click and both Shift drag orders')
    print('PASS stack snapping, expanded resize, fit to contents and list extraction')
    print('PASS group search, reorder, pins and cross-flow drops')
    print('PASS group drag, fold, previous view, persistence, flow changes, undo, Float and note drops')
