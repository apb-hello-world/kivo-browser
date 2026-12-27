"""Two real Firefox profiles. Optionally seed the encrypted vault with a pre-v2 package."""
import json
import os
import tempfile
from pathlib import Path
from storage_test import browser, demo, run, wait

init = """
  window.svc=ChromeUtils.importESModule(
    'moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs').ContextualIdentityService;
  window.makeID=name=>svc.create(name,'circle','blue').userContextId;
  window.work=()=>m.spaces.find(w=>w.name==='Shared work');
  window.info=()=>['Inherited','Override','Explicit default'].map(name=>work().flows.find(f=>f.name===name)).map(f=>[f.context??null,...f.tabs.map(t=>[m.context(t),m.explicitContext(t)])]);
  window.cp=()=>JSON.parse(m.database.syncState);
  window.dialog=()=>document.querySelector('#sync-review[open]');
"""
seed = """
  const n=makeID('Business'), ads=makeID('Marketing');
  const w=m.activeSpace();w.name='Shared work';w.context=n;
  const f=m.make('Inherited');w.flows.push(f);
  m.newCard(f);m.newCard(f);m.reopen(gBrowser.selectedTab,ads);
  m.newCard(f);m.reopen(gBrowser.selectedTab,0);
  const g=m.make('Override');g.context=ads;w.flows.push(g);
  m.newCard(g);m.newCard(g);m.reopen(gBrowser.selectedTab,n);
  const h=m.make('Explicit default');h.context=0;w.flows.push(h);m.newCard(h);
  const privateSpace=m.makeSpace('Local data');privateSpace.localOnly=true;
  privateSpace.context=makeID('Do not share');privateSpace.flows.push(m.make('Private'));
  m.spaces.push(privateSpace);m.save();
  return [n,ads];
"""


def checked(js, expr="m.folderSync.sync()"):
    assert run(js, "return await "+expr), js("return m.folderSync.status")


def review(js, expr, accept=True, link=False):
    js("window.done=null;"+expr+".then(x=>window.done=x)")
    wait(js, "dialog()||done!==null")
    assert js("return !!dialog()?.classList.contains('container-review')"), js("return m.folderSync.status")
    if link:
        assert js("""const list=[...dialog().querySelectorAll('select')];
          if(list.length!==2||list.some(s=>s.value!==''))return false;
          list.find(s=>s.parentElement.textContent.startsWith('Marketing')).value=String(window.chosen);
          return true""")
    js("dialog().querySelector('.primary').click()" if accept else "dialog().close()")
    wait(js, "done!==null")
    assert js("return done") == accept, js("return m.folderSync.status")


def verify(js, n, ads):
    expected = [[None, [n, False], [ads, True], [0, True]],
                [ads, [ads, False], [n, True]], [0, [0, False]]]
    actual = js("return info()")
    assert actual == expected, (actual, expected)
    assert js("return work().context") == n
    assert js("""const x=cp(), rows=JSON.stringify(x.rows);
      return x.version===2 && !rows.includes('"context":') && !rows.includes('Do not share') &&
        !rows.includes('Local data') && x.rows.filter(([k])=>k.startsWith('container/')).length===2""")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as temp:
    root = Path(temp)
    vault = root/'vault'
    vault.mkdir()
    join = "m.folderSync.connect("+json.dumps(str(vault))+",'temporary passphrase',false,()=>true)"
    create = join.replace(',false,', ',true,')
    stage = os.getenv('KIVO_LEGACY_STAGE')
    if stage:
        current = demo.EXE
        os.environ['KIVO_TEST_STAGE'] = stage
        demo.use_staged_runtime()
        with browser(root/'desktop') as a:
            a(init)
            n, ads = a(seed)
            checked(a, create)
            assert a("""return JSON.stringify(cp().rows).includes('"context":') && cp().version!==2""")
            a("m.folderSync.pause()")
        demo.EXE = current
        del os.environ['XUL_APP_FILE'], os.environ['KIVO_TEST_STAGE']
    with browser(root/'desktop') as a, browser(root/'laptop') as b:
        a(init)
        b(init)
        wrong, existing, chosen = b("""window.chosen=0;
          const x=makeID('Other account'),y=makeID('Business');window.chosen=makeID('Existing ads');
          return [x,y,window.chosen]""")
        if stage:
            assert wrong == n
            assert not run(b, "return await "+join)
            assert b("return !work() && m.folderSync.status.includes('original desktop')"), b("return m.folderSync.status")
            review(a, join, False)
            assert a("return cp().version!==2")
            review(a, 'm.folderSync.sync()')
            print('Legacy writer migrated after review, foreign numeric ID rejected')
        else:
            n, ads = a(seed)
            checked(a, create)
        verify(a, n, ads)
        original=b("return m.identities().map(i=>i.userContextId)")
        review(b, join, False)
        assert b("return !work()") and original==b("return m.identities().map(i=>i.userContextId)")
        review(b, join, link=True)
        other = b("return work().context")
        assert other not in (wrong, existing, chosen)
        verify(b, other, chosen)
        checked(a)
        checked(b)
        verify(a, n, ads)
        verify(b, other, chosen)
        print('Separate same-name store, explicit link, overrides and two-way sync passed')
        b("m.folderSync.pause()")
        a("m.folderSync.pause()")
    with browser(root/'laptop') as b:
        b(init)
        checked(b, join)
        verify(b, other, chosen)
        print('Portable bindings survived a browser restart')
        b("m.folderSync.pause()")
        with browser(root/'desktop') as a:
            a(init)
            checked(a, join)
            a("""const w=work(), f=w.flows.find(f=>f.name==='Inherited');
                w.context=w.flows.find(f=>f.name==='Override').context;
                m.reopen(f.tabs[0],w.context,f,false);m.save()""")
            checked(a)
            a("m.folderSync.pause()")
        b("""window.originalTab=work().flows.find(f=>f.name==='Inherited').tabs[0];
             window.cardID=m.identity(originalTab)""")
        for approve in (False, True):
            b("window.done=null;"+(join if not approve else "m.folderSync.sync()")+".then(x=>window.done=x)")
            wait(b,"dialog()||done!==null")
            assert b("return dialog()?.textContent.includes('Reopen cards')"), b("return m.folderSync.status")
            b("dialog().querySelector('.primary').click()" if approve else "dialog().close()")
            wait(b,"done!==null")
            assert b("return done")==approve, b("return m.folderSync.status")
            if not approve:
                verify(b, other, chosen)
                assert b("return originalTab.isConnected")
        assert b("return work().context")==chosen
        assert b("""const f=work().flows.find(f=>f.name==='Inherited');
          return !originalTab.isConnected && m.identity(f.tabs[0])===cardID &&
            m.context(f.tabs[0])===work().context && !m.explicitContext(f.tabs[0]) &&
            m.context(f.tabs[2])===0 && m.explicitContext(f.tabs[2])"""), b("return info()")
        print("Cancel retained the old browser. Approval recreated the inherited card only.")
