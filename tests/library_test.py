"""Hybrid Library integration against real Places in a disposable profile."""
import base64
import os
from pathlib import Path
import tempfile
import time
from storage_test import browser, wait, run, demo

demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)/"library"
    with browser(profile) as js:
        def shot(name):
            if os.getenv("KIVO_SHOTS"):
                time.sleep(.4)
                Path("dist/library-"+name+".png").write_bytes(base64.b64decode(
                    js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("""window.resizeTo(1200,810);m.closeOverview();
          window.q=s=>document.querySelector(s);
          window.all=s=>Array.from(document.querySelectorAll(s));
          window.errors=()=>Services.console.getMessageArray().filter(x=>/library|LibraryStore/i.test(x.message)).slice(-4).map(x=>x.message.slice(0,280));""")
        print(js("return [!!m.library,errors()]"))
        run(js,"""const {PlacesUtils:p}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
          for(const host of ['trails','reading','design','notes','development','patterns']){
            await p.bookmarks.insert({parentGuid:p.bookmarks.unfiledGuid,url:'https://'+host+'.invalid/',title:'Saved '+host});
          }""")
        js("q('.kl-tabs button:last-child').click()")
        time.sleep(.8)
        print(js("return [q('.kl-error')?.textContent,errors(),q('#pins-sidebar').innerText.slice(0,250)]"))
        shot("expanded")
        wait(js,"q('.kl-tile')")
        js("q('aside .kl-primary').click()")
        js("""const fields=all('#library-form input');
          fields[0].value='Field notes';fields[1].value='https://field.invalid/';
          fields[4].checked=true;fields.at(-1).value='Outdoors';
          q('#library-form .kl-primary').click()""")
        wait(js,"all('.kl-entry').some(b=>b.textContent.includes('Outdoors'))")
        js("""all('.kl-entry').find(b=>b.textContent.includes('Outdoors')).click();
          q('.kl-tools button:nth-child(2)').click();
          q('.kl-search').value='Field';q('.kl-search').dispatchEvent(new window.Event('input'));
          q('.kl-switch').click()""")
        wait(js,"m.camera().zoom<1 && q('aside .kl-tile')")
        shot("compact")
        assert js("return q('aside .kl-search').value==='Field'&&q('.kl-picker').textContent==='Outdoors'")
        js("""const dt=new window.DataTransfer(), deck=gBrowser.tabpanels,r=deck.getBoundingClientRect();
          q('.kl-tile').dispatchEvent(new window.DragEvent('dragstart',{dataTransfer:dt,bubbles:true}));
          deck.dispatchEvent(new window.DragEvent('drop',{dataTransfer:dt,bubbles:true,clientX:r.x+180,clientY:r.y+200}));""")
        wait(js,"m.rows().some(r=>r.tabs.some(t=>t.linkedBrowser.currentURI.spec.includes('field.invalid')))")
        js("q('.kl-switch').click()")
        assert js("return q('.kl-search').value==='Field' && q('.kl-tools .chosen').textContent==='Unread'")
        for section in ['Read later','Downloads','Media','History','Routing','Notes','Files','Trash','Saved flows']:
            js(f"all('aside .kl-entry').find(b=>b.textContent.startsWith('{section}')).click()")
            assert js(f"return q('.kl-primary').textContent==='Save current flow' === {str(section=='Saved flows').lower()} && q('#kivo-library h1').textContent==='{section}'")
        js("q('.kl-primary').click();q('#library-form .kl-primary').click()")
        wait(js,"q('.kl-box strong')")
        js("window.n=m.flows.length;q('.kl-box button').click()")
        wait(js,"m.flows.length===n+1 && !m.library.active")
        js("""m.library.open('Routing');q('aside .kl-primary').click();
          window.domain=q('#library-form input');
          domain.value='redd.it';domain.oninput()""")
        wait(js,"q('.kl-related strong')?.textContent==='Reddit'")
        js("""q('.kl-related input[type=checkbox]').click();
          const old=all('.kl-related label').find(l=>l.textContent==='old.reddit.com');
          old.querySelector('input').click();
          q('.kl-related input[type=text]').value='*.route.invalid';
          q('.kl-related .kl-row button').click();
          const f=all('#library-form select')[1];f.selectedIndex=0;f.onchange();
          window.dest=f.value;
          q('#library-form .kl-primary').click()""")
        wait(js,"q('.kl-box strong')?.textContent==='redd.it'")
        assert js("""const v=q('.kl-domains').textContent;
          return v.includes('www.reddit.com')&&!v.includes('old.reddit.com')&&v.includes('*.route.invalid')""")
        js("""q('.kl-box [aria-label=Edit]').click()""")
        wait(js,"q('.kl-related strong')?.textContent==='Reddit'")
        assert js("""return q('.kl-related input[type=checkbox]').indeterminate""")
        js("q('#library-form .kl-primary').click()")
        wait(js,"!q('#library-form')")
        print("PASS service lookup by short domain, exclusions and custom alias")
        js("""Services.prefs.setStringPref(m.defaultKey,m.flows.find(f=>f.id!==dest).id);
          window.browserDOMWindow.openURI(Services.io.newURI('https://test.route.invalid/'),null,
            Ci.nsIBrowserDOMWindow.OPEN_NEWTAB,Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
            Services.scriptSecurityManager.getSystemPrincipal(),null)""")
        # External links open in Float first. Keep should honor the rule.
        wait(js,"m.floatWindow?.document.querySelector('#float-keep:enabled')")
        js("m.floatWindow.document.querySelector('#float-keep').click()")
        wait(js,"m.flows.find(f=>f.id===dest).tabs.some(t=>t.linkedBrowser.currentURI.spec.includes('test.route.invalid'))")
        js("Services.prefs.clearUserPref(m.defaultKey)")
        js("m.library.open('Downloads')")
        run(js,"""const {Downloads}=ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
          const d=await Downloads.createDownload({source:'data:text/plain,library',
             target:PathUtils.join(PathUtils.profileDir,'sample.txt')});
          await (await Downloads.getList(Downloads.PUBLIC)).add(d);
          await d.start();""")
        wait(js,"q('.kl-box')?.textContent.includes('Completed')")
        js("q('.kl-box [aria-label=\"Add to canvas\"]').click()")
        wait(js,"m.noteBoxes().some(n=>n.asset?.name==='sample.txt')")
        js("q('.kl-picker').click()")
        wait(js,"q('#library-picker:popover-open')")
        shot("picker")
        js("q('#library-picker .kl-entry').click()")
        wait(js,"q('aside .kl-tile')")
        assert not js("return errors()")
        print("Routing, downloads, canvas, Library round trip OK")
    with browser(profile) as js:
        js("m.library.open('Read later')")
        wait(js,"document.querySelector('.kl-tile')?.textContent.includes('Field notes')")
        js("""window.q=s=>document.querySelector(s);
          q('.kl-cover').click();
          q('#library-form [aria-label="Edit bookmark"]').click();
          Array.from(document.querySelectorAll('#library-form input')).at(-1).value='Research';
          q('#library-form .kl-primary').click()""")
        wait(js,"q('.kl-nav').textContent.includes('Research1')")
        assert js("return q('.kl-nav').textContent.includes('Outdoors1') && document.querySelectorAll('.kl-tile').length===1")
        js("m.library.open('Saved flows')")
        wait(js,"document.querySelector('.kl-box strong')")
        print("Library metadata survived restart")
        js("m.closeOverview();m.library.open('Read later')")
        wait(js,"q('.kl-group')")
        js("q('.kl-group').click()")
        shot("collections")
        js("""q('.kl-groups input').click();
          q('#library-form .kl-primary').click()""")
        wait(js,"q('.kl-nav').textContent.includes('Outdoors0') && !q('#library-form')")
        assert js("return q('.kl-group').textContent==='Research' && !!q('.kl-tile .chosen')")
        js("q('[aria-label=\"Bookmark actions\"]').click()")
        shot("actions")
        js("q('#library-form [aria-label=\"Edit bookmark\"]').click()")
        shot("editor")
        js("q('#library-form').close();q('.kl-tabs button').click()")
        wait(js,"!document.querySelector('#fly') && !m.library.active")
        js("""window.fit=()=>gBrowser.tabpanels.hasAttribute('data-maximized');
          window.alignControl=()=>q('.live-card[data-current] .card-align');
          m.openPeek(gBrowser.selectedBrowser,'about:blank',{triggeringPrincipal:Services.scriptSecurityManager.getSystemPrincipal()})""")
        wait(js,"q('#peek-keep')")
        js("q('#peek-keep').click()")
        wait(js,"!m.peek && fit()")
        js("m.showLibraryCanvas()")
        wait(js,"m.camera().zoom<1 && alignControl()?.title==='Align this card'")
        js("alignControl().click()")
        wait(js,"!fit() && alignControl()?.title==='Maximize'")
        js("alignControl().click()")
        wait(js,"fit()")
        print("PASS collection membership, Peek promotion and Align then Maximize")
