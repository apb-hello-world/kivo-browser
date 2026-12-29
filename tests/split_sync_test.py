"""Desktop end of the SplitCards fixture in Native/App/SyncRecoveryCheck.swift."""
import json
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

demo.use_staged_runtime()


def sync(js, expr="m.folderSync.sync()"):
    assert run(js, "return await "+expr), js("return m.folderSync.status")


def layout(js):
    return js("""const [a,b]=m.flows[0].tabs, g=m.group(a);
        return [g?.name,g?.width,g?.height,g?.weights.get(a),g?.weights.get(b),
                m.aliases.get(a)??null,g?.pages[0]===a && g?.pages[1]===b && m.group(b)===g]""")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    folder=root/"vault"
    folder.mkdir()
    connect="m.folderSync.connect("+json.dumps(str(folder))+",'temporary split fixture',"
    with browser(root/"one") as a, browser(root/"two") as b:
        a("""m.activeSpace().name='Split fixture';
          const [left,right]=m.flows[0].tabs;
          m.nameCard(left,'Custom');m.join(right,left,'Reading');
          const g=m.group(left);
          g.width=1280;g.height=832;g.weights.set(left,1);g.weights.set(right,3);
          m.save()""")
        b("m.activeSpace().name='Other device';m.save()")
        sync(a,connect+"true,()=>true)")
        sync(b,connect+"false,()=>true)")
        b("m.switchSpace(m.spaces.find(w=>w.name==='Split fixture'))")
        wait(b,"m.activeSpace().name==='Split fixture'")
        assert layout(b)==["Reading",1280,832,1,3,"Custom",True],layout(b)
        sync(a)
        b("""const [left,right]=m.flows[0].tabs,g=m.group(left);
          g.width=1024;g.height=768;g.weights.set(left,2);g.weights.set(right,2);
          m.aliases.delete(left);m.save()""")
        sync(b)
        sync(a)
        assert layout(a)==["Reading",1024,768,2,2,None,True],layout(a)
        a("m.ungroup(m.flows[0].tabs[0]);m.save()")
        sync(a)
        sync(b)
        assert b("return m.flows[0].tabs.slice(0,2).every(tab=>!m.group(tab))")
        print("PASS encrypted split order, dimensions, weights, alias reset and separation")
        assert a("""const btn=document.getElementById("sidebar-button"),side=document.getElementById("pins-sidebar");
            const start=side.hidden;btn.doCommand();const toggled=side.hidden!==start;
            btn.doCommand();return toggled && side.hidden===start""")
        a("""const [left,right]=m.flows[0].tabs;
          const flow=m.make('Partner');m.flows.push(flow);m.insert(right,flow);
          m.activeSpace().free=true;
          m.coordinates.set(left,{x:100,y:240,locked:true});m.coordinates.set(right,{x:1800,y:400});
          const ids=[m.identity(left),m.identity(right)];
          m.join(left,right,"Compare");
          const pair=m.viewSplit(left);
          if(!pair||pair.record.pages.join()!=ids.join())throw Error("Missing link");
          pair.record.weights=[1,3];m.save();m.jumpCard(right)""")
        panes="document.querySelectorAll('.live-card[data-pane]').length===2"
        wait(a,panes)
        def linked(js):
            return js("""const left=m.flows[0].tabs[0],right=m.flows.find(f=>f.name==='Partner')?.tabs[0];
              const s=m.viewSplit(left);
              return [s?.name,s?.pages[1]===right,s?.weights.get(right),m.members(left).length,
                  m.coordinates.get(left)?.x,m.coordinates.get(right)?.y]""")
        wanted=["Compare",True,3,1,100,400]
        assert linked(a)==wanted,linked(a)
        sync(a)
        sync(b)
        assert linked(b)==wanted,linked(b)
        b("m.jumpCard(m.flows[0].tabs[0])")
        try:
            wait(b,panes)
        except AssertionError:
            print(b("""return [m.current().name,document.querySelectorAll('.live-card[data-pane]').length,
                m.activeSpace().splitViews,m.flows.flatMap(f=>f.tabs.map(t=>[t.selected,t.hasAttribute('pending'),
                m.sleepingPane.has(t),m.mounted(t),!!m.viewSplit(t)])),
                Services.console.getMessageArray().filter(x=>/live-cards|flows.js/.test(x.message)).slice(-3).map(x=>x.message.slice(0,240))]"""))
            raise
        b("m.renameGroup(m.flows[0].tabs[0],'Pair')")
        sync(b)
        sync(a)
        assert linked(a)==['Pair']+wanted[1:],linked(a)
        a("m.ungroup(m.flows[0].tabs[0])")
        sync(a)
        sync(b)
        assert linked(b)==[None,False,None,1,100,400],linked(b)
        print("PASS Kivo sidebar, cross-Flow panes, locked coordinates, sync, rename, separation")
        a("""const f=m.flows[0],g=m.flows.find(f=>f.name==='Partner');
          const t=f.tabs[0],peer=g.tabs[0];
          g.cardGroups=[{id:crypto.randomUUID(),name:'Weather',ids:['p:'+m.identity(peer)],collapsed:true}];
          m.join(t,peer,'Compare');m.jumpCard(peer)""")
        wait(a,panes)
        assert a("return m.cardGroups.groupOf(gBrowser.selectedTab)?.collapsed")
        a("gBrowser.removeTab(gBrowser.selectedTab,{animate:false})")
        wait(a,"!m.viewSplit(m.flows[0].tabs[0])")
        a("document.getElementById('History:UndoCloseTab').doCommand()")
        wait(a,"m.viewSplit(m.flows[0].tabs[0])?.pages.length===2")
        print("PASS opening a grouped partner, closing one page and undoing the close")
        a("""const left=m.flows[0].tabs[0];
          m.ungroup(left);m.jumpCard(left);
          if(document.getElementById('pins-sidebar').hidden)m.navigationActions.sidebar()""")
        wait(a,"[...document.querySelectorAll('.nav-card')].some(t=>t.cardTab===gBrowser.selectedTab)")
        a("""const node=[...document.querySelectorAll('.nav-card')].find(t=>t.cardTab===gBrowser.selectedTab);
          node.dispatchEvent(new window.MouseEvent('contextmenu',
             {bubbles:true,cancelable:true,button:2,clientX:210,clientY:160}));
          const menu=document.getElementById('card-menu');
          menu.querySelector('[data-action=group]').click();
          const search=menu.querySelector('input');
          search.value='Partner'; search.dispatchEvent(new window.Event('input'));
          const matches=[...menu.querySelectorAll('[data-action=partner]')].filter(el=>!el.hidden);
          if(matches.length!==1)throw Error("Expected exactly one partner");
          matches[0].click();menu.querySelector('form button').click()""")
        wait(a,panes)
        assert a("""return document.querySelectorAll('[aria-label^="Split with "]').length>=2""")
        print("PASS sidebar picker, filtered partner, both indicators and Page view")
