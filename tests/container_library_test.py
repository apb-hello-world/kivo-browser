"""Exercise the installed Gecko hooks and Kivo Library in an isolated profile."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from contextlib import ExitStack
from pathlib import Path
import tempfile
from threading import Thread
from storage_test import browser, wait, run, demo

demo.use_staged_runtime()


class Pages(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"<title>Visit " + self.path.encode() + b"</title>Page")

    def log_message(self, *args):
        pass


def setup(js):
    js("""window.L=ChromeUtils.importESModule('chrome://browser/content/LibraryStore.sys.mjs');
          window.filterLibrary=id=>{const picker=document.querySelector('.kl-identity');picker.value=id;picker.onchange()};
          window.P=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs').PlacesUtils;
          window.q=s=>document.querySelector(s);
          window.all=s=>Array.from(document.querySelectorAll(s));
          window.errors=()=>Services.console.getMessageArray().filter(x=>/LibraryStore|UrlbarProvider|library.js|Tabbrowser.sys/.test(x.message)).slice(-5).map(x=>x.message.slice(0,250));
          window.visit=(path,id)=>{const t=gBrowser.addWebTab(base+path,{userContextId:id});gBrowser.selectedTab=t;return t;};""")


def suggest(js, query):
    # Firefox may cancel the entire first query as the selected tab gains
    # focus. Require a completed query, including for negative assertions.
    return run(js, f"""let result;
        for(let attempt=0;attempt<3;attempt++){{
            await new Promise(resolve=>window.requestAnimationFrame(()=>window.requestAnimationFrame(resolve)));
            gURLBar.focus();
            gURLBar.value='{query}';
            gURLBar.startQuery({{searchString:'{query}'}});
            result=await gURLBar.lastQueryContextPromise;
            if(result?.results?.length && result.searchString==='{query}' &&
               result.userContextId===gBrowser.selectedTab.userContextId)break;
        }}
        if(!result?.results?.length||result.searchString!=='{query}'||result.userContextId!==gBrowser.selectedTab.userContextId)
            throw Error("Missing or stale address bar query");
        const items=result.results.map(r=>[r.providerName,r.payload.url,r.payload.title]);
        gURLBar.view.close();gURLBar.inputField.blur();return items;""")


def save(js, title):
    js("""if(gBrowser.selectedTab.userContextId)
              document.getElementById('Browser:AddBookmarkAs').doCommand();
          else m.library.bookmarkCard(gBrowser.selectedTab);""")
    wait(js,"q('#library-form .kl-primary')")
    assert js("return q('#library-form h2').textContent")=="Save bookmark"
    js(f"""const fields=all('#library-form input');
          fields[0].value='{title}';fields[4].checked=true;fields.at(-1).value='{title} collection';
          q('#library-form .kl-primary').click()""")
    wait(js,"!q('#library-form')")


with ThreadingHTTPServer(("127.0.0.1", 0), Pages) as server, ExitStack() as cleanup, tempfile.TemporaryDirectory(
        dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    Thread(target=server.serve_forever, daemon=True).start()
    cleanup.callback(server.shutdown)
    profile=Path(tmp)/"container-library"
    base=f"http://127.0.0.1:{server.server_port}/"
    with browser(profile) as js:
        setup(js)
        js(f"window.base='{base}';window.work=visit('workonly',2)")
        wait(js,"work.linkedBrowser.contentTitle==='Visit /workonly'")
        assert not js("return work.linkedBrowser.browsingContext.useGlobalHistory")
        assert not run(js,"return await P.history.hasVisits(base+'workonly')")
        assert run(js,"return (await L.containerHistory(2))[0]?.title")=="Visit /workonly"
        assert run(js,"""const tree=await P.promiseBookmarksTree(P.bookmarks.rootGuid);
            return tree.children.every(root=>!root.children?.length);""")
        print("PASS fresh profile has no Firefox starter bookmarks or folders")
        js("window.home=visit('shared',0)")
        wait(js,"home.linkedBrowser.contentTitle==='Visit /shared'")
        save(js,"Personalbook")
        js("window.campaign=visit('shared',2)")
        wait(js,"campaign.linkedBrowser.contentTitle==='Visit /shared'")
        save(js,"Campaignbook")
        assert run(js,"return (await P.bookmarks.fetch({url:base+'shared'})).title")=="Personalbook"
        assert run(js,"return (await m.startLinks()).later.map(x=>x.title)")==["Campaignbook"]
        assert run(js,"""const {captureLibrary}=ChromeUtils.importESModule("chrome://browser/content/LibrarySync.sys.mjs");
            const data=JSON.stringify(await captureLibrary());
            return data.includes('Personalbook')&&!data.includes('Campaignbook');""")
        print("PASS independent same-URL bookmarks and new card links")
        js("m.library.open('Bookmarks')")
        wait(js,"q('.kl-tile')?.textContent.includes('Campaignbook')")
        assert js("""return q('.kl-identity').value==='all'&&
           q('[data-container="0"]').textContent.includes('Personalbook')&&
           q('[data-container="2"]').textContent.includes('Campaignbook')""")
        js("""q('[data-container="2"] .kl-container-heading').click();
            window.searchLibrary=value=>{const field=q('.kl-search');field.value=value;field.oninput()};""")
        assert js("""return !q('[data-container="2"] .kl-tile')&&q('[data-container="0"]').textContent.includes('Personalbook')""")
        js("searchLibrary('Campaignbook')")
        assert js("return all('.kl-tile').length===1&&q('.kl-tile').textContent.includes('Campaignbook')")
        js("searchLibrary('')")
        assert js("""return !q('[data-container="2"] .kl-tile')&&q('[data-container="0"]').textContent.includes('Personalbook')""")
        js("""q('[data-container="2"] .kl-container-heading').click();
            q('[data-container="2"] [aria-label="Mark read"]').click()""")
        wait(js,"q('[data-container=\"2\"] [aria-label=\"Mark unread\"]')")
        js("q('.kl-tools [aria-label=Unread]').click()")
        assert js("""return !q('[data-container="2"] .kl-tile')&&q('[data-container="0"]').textContent.includes('Personalbook')""")
        js("q('.kl-tools [aria-label=All]').click()")
        assert js("""return q('[data-container="2"]').textContent.includes('Campaignbook')""")
        print("PASS grouped Library search, collapse and independent read status")
        js("filterLibrary(2)")
        wait(js,"all('.kl-tile').length===1&&q('.kl-tile').textContent.includes('Campaignbook')")
        js("m.library.open('History')")
        wait(js,"all('.kl-history').length===2")
        js("gBrowser.selectedTab=home;m.library.open('Bookmarks');filterLibrary(0)")
        wait(js,"all('.kl-tile').some(b=>b.textContent.includes('Personalbook'))")
        assert not js("return q('.kl-nav').textContent.includes('Campaignbook')")
        js("m.library.close();gBrowser.selectedTab=campaign")
        result=suggest(js,"workonly")
        assert any(r[1]==base+"workonly" for r in result),(result,js("return [errors(),gBrowser.selectedTab.userContextId]"))
        assert [r[2] for r in suggest(js,"book") if r[1]==base+"shared"]==["Campaignbook"]
        assert all(r[1]!=base+"shared" for r in suggest(js,"Personalbook"))
        js("window.usual=visit('usual',0)")
        wait(js,"usual.linkedBrowser.contentTitle==='Visit /usual'")
        assert all(r[1]!=base+"workonly" for r in suggest(js,"workonly"))
        titles=[r[2] for r in suggest(js,"book") if r[1]==base+"shared"]
        assert titles==["Personalbook"],titles
        js("window.other=visit('otheronly',1)")
        wait(js,"other.linkedBrowser.contentTitle==='Visit /otheronly'")
        assert not run(js,"return (await m.startLinks()).later.length")
        assert not run(js,"return (await L.searchContainer(1,'book')).length")
        assert not js("return errors()")
        print("PASS native address suggestions and a second named container")
        js("""gBrowser.selectedTab=campaign;m.openPalette();
            q('.palette-filters button:last-child').click();
            const field=q('#palette-query');field.value='book';
            field.dispatchEvent(new window.Event('input',{bubbles:true}));""")
        wait(js,"q('.palette-result[data-kind=Bookmark]')?.textContent.includes('Campaignbook')")
        assert not js("return q('#palette-results').textContent.includes('Personalbook')")
        js("q('.palette-result[data-kind=Bookmark]').click()")
        wait(js,"gBrowser.selectedTab!==campaign&&gBrowser.selectedBrowser.contentTitle==='Visit /shared'")
        assert js("return gBrowser.selectedTab.userContextId===2&&m.explicitContext(gBrowser.selectedTab)")
        print("PASS Library palette search and opening in the originating account")
        js("window.fromPalette=gBrowser.selectedTab;m.library.open('Bookmarks')")
        wait(js,"q('[data-container=\"2\"] .kl-tile')?.textContent.includes('Campaignbook')")
        js("""q('[data-container="2"] .kl-cover').click();q('#library-form [aria-label="Edit bookmark"]').click();
            q('#library-form input').value='Edited campaign';q('#library-form .kl-primary').click()""")
        wait(js,"!q('#library-form')&&q('[data-container=\"2\"] .kl-tile')?.textContent.includes('Edited campaign')")
        js("""q('[data-container="2"] .kl-cover').click();q('#library-form [aria-label="Open page"]').click()""")
        wait(js,"gBrowser.selectedTab!==fromPalette&&gBrowser.selectedBrowser.contentTitle==='Visit /shared'")
        assert js("return gBrowser.selectedTab.userContextId===2&&m.explicitContext(gBrowser.selectedTab)")
        js("m.save()")
    with browser(profile) as js:
        setup(js)
        js(f"window.base='{base}';gBrowser.selectedTab=gBrowser.tabs.find(t=>t.userContextId===2);m.library.open('Bookmarks')")
        js("filterLibrary(2)")
        wait(js,"q('.kl-tile')?.textContent.includes('Edited campaign')")
        assert run(js,"return (await L.containerHistory(2)).some(r=>r.url===base+'workonly')")
        js("""q('.kl-cover').click();q('#library-form [aria-label="Remove bookmark"]').click();
            q('#library-form .kl-primary').click()""")
        wait(js,"!q('#library-form')&&!q('.kl-tile')")
        js("m.library.open('History')")
        wait(js,"q('.kl-history')")
        js("q('aside .kl-primary').click();q('#library-form .kl-primary').click()")
        wait(js,"!q('#library-form')&&!q('.kl-history')")
        assert run(js,"return await P.history.hasVisits(base+'shared')")
        assert run(js,"return (await L.containerHistory(1)).some(r=>r.url===base+'otheronly')")
        assert run(js,"return (await P.bookmarks.fetch({url:base+'shared'})).title")=="Personalbook"
        print("PASS restart, scoped removal and clear history")
        run(js,"await L.sanitizeContainerHistory([1,2])")
        assert run(js,"return (await L.containerHistory(1)).length")
        run(js,"""const {Sanitizer}=ChromeUtils.importESModule('resource:///modules/Sanitizer.sys.mjs');
            await Sanitizer.sanitize(['browsingHistoryAndDownloads'],{ignoreTimespan:true});""")
        assert not run(js,"return (await L.containerHistory(1)).length")
        print("PASS time-range and global cleanup for named history")
