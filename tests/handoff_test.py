"""Preview 39 handoff through a real folder and independent disposable profiles."""
import json
import tempfile
import time
from pathlib import Path

from storage_test import browser, demo, run, wait

demo.use_staged_runtime()
demo.SITES = ["https://example.invalid/source"]
demo.PREFS += 'user_pref("cardbrowser.navigation.behavior","Always open");\n'


def inbox(js):
    return run(js, "return await m.folderSync.received()")


def card_menus(js):
    for selector in (".live-card[data-current] .card-strip", "#pins-sidebar .nav-card"):
        js("window.handoffTarget=()=>[...document.querySelectorAll("+json.dumps(selector)+")]"
           ".find(node=>node.cardTab===gBrowser.selectedTab)")
        wait(js, "handoffTarget()")
        js("""handoffTarget().dispatchEvent(new window.MouseEvent('contextmenu',
            {bubbles:true,cancelable:true,clientX:190,clientY:120}))""")
        assert js("""return !!document.querySelector(
            '#card-menu:popover-open [data-action=send]:enabled')"""), selector
        js("document.getElementById('card-menu').hidePopover()")
    print("PASS Send to device on Canvas and sidebar")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)
    folder = root / "vault"
    folder.mkdir()

    def connect(js, name, create=False):
        js("m.closeOverview();Services.prefs.setStringPref('kivo.localSync.name'," + json.dumps(name) + ")")
        expr = "return await m.folderSync.connect(" + json.dumps(str(folder)) + ",'test data only'," + json.dumps(create) + ",()=>true)"
        assert run(js, expr), js("return m.folderSync.status")
        assert js("return m.folderSync.watching"), "Windows folder watcher unavailable"

    def replica_state():
        return sorted((p.name,p.stat().st_mtime_ns) for p in folder.glob("*.replica"))

    with browser(root / "desktop") as a:
        connect(a, "Desktop", True)
        wait(a, "m.portableURL(gBrowser.selectedBrowser.currentURI.spec)")
        card_menus(a)
        a("""handoffTarget().dispatchEvent(new window.MouseEvent('contextmenu',
            {bubbles:true,cancelable:true,clientX:190,clientY:120}))
            document.querySelector('#card-menu [data-action=send]').click()""")
        wait(a, "document.querySelector('#library-form .kl-delivery-help')")
        assert a("return document.querySelector('.kl-delivery-help').textContent.includes('No other devices')")
        a("""document.querySelector('#library-form [aria-label="Open Sync settings"]').click()""")
        wait(a, "document.querySelector('#card-options:popover-open') && !document.getElementById('settings-sync').hidden")
        a("document.getElementById('card-options').hidePopover()")
        print("PASS empty recipient list explains how to connect and opens Sync settings")
        with browser(root / "laptop") as b:
            connect(b, "Laptop")
            wait(a, "m.folderSync.devices().length===1")
            start = time.monotonic()
            a("for(let i=0;i<6;i++){m.activeSpace().name='Batch '+i;m.save()}")
            wait(b, "m.spaces.some(w=>w.name==='Batch 5')")
            print("PASS automatic workspace edit in %.2fs" % (time.monotonic()-start))
        before = replica_state()
        assert not run(a,"return await m.folderSync.send('all','https://example.invalid/?access_token=secret','Sensitive')")
        wait(a, "document.querySelector('.live-card[data-current] .card-strip')")
        card_menus(a)
        a("""document.querySelector('.live-card[data-current] .card-strip')
          .dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:190,clientY:120}))
          document.querySelector('#card-menu [data-action=send]').click()""")
        wait(a, "document.querySelector('.kl-send')")
        a("document.querySelector('.kl-send').click()")
        for _ in range(80):
            if replica_state() != before:
                break
            time.sleep(.1)
        assert before != replica_state()
        assert all(b'example.invalid' not in p.read_bytes() for p in folder.iterdir() if p.is_file())
        with browser(root / "laptop", purge=False) as b:
            connect(b, "Laptop")
            links = inbox(b)
            assert len(links)==1 and links[0]["name"]=="Desktop" and links[0]["url"].endswith("/source"), links
            wait(b, "document.querySelector('.kl-delivery')")
            count = b("return m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).length")
            b("document.querySelector('.kl-delivery .kl-link').click()")
            wait(b, "document.querySelector('#library-form[open]')")
            b("""document.querySelector('#library-form [aria-label="Open existing card"]').click()""")
            wait(b, "!document.querySelector('.kl-delivery') && gBrowser.selectedBrowser.currentURI.spec.endsWith('/source')")
            assert b("return m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).length")==count
            assert b("return m.identity(gBrowser.selectedTab)")==links[0]["card"]
            assert len(inbox(b))==1
            b("m.library.open('Received')")
            wait(b, "document.querySelector('.kl-received')")
            b("""document.querySelector('.kl-received [aria-label="Open"]').click()""")
            wait(b, "document.querySelector('#library-form[open]')")
            b("""document.querySelector('#library-form [aria-label="Preview on this device"]').click()""")
            wait(b, "gBrowser.selectedTab.kivoReceived && gBrowser.selectedBrowser.currentURI.spec.endsWith('/source')")
            b("""window.temp=gBrowser.selectedTab;window.tempID=m.identity(temp);
                 window.hasTemp=()=>JSON.parse(m.database.data).spaces.some(w=>w.flows.some(f=>f.pages.some(p=>p.id===tempID)));
                 m.storageChanged()""")
            wait(b, "document.querySelector('.tree-row[data-received-preview]') && document.querySelector('.live-card[data-received-preview]')")
            assert b("return !hasTemp() && !gBrowser.selectedBrowser.browsingContext.useGlobalHistory")
            b("m.jumpCard(m.current().tabs.find(t=>t!==temp));m.jumpCard(temp)")
            wait(b, "gBrowser.selectedTab===temp")
            b("""document.querySelector('.live-card[data-received-preview] .card-keep-received').click()""")
            wait(b, "!temp.kivoReceived && hasTemp()")
            print("PASS temporary Received card stays out of storage until kept")
            b("m.library.open('Received')")
            wait(b, "document.querySelector('.kl-received')")
            b("""document.querySelector('.kl-received [aria-label="Open"]').click()""")
            wait(b, "document.querySelector('#library-form[open]')")
            b("""document.querySelector('#library-form [aria-label="Open as new card"]').click()""")
            wait(b, "m.spaces.flatMap(w=>w.flows.flatMap(f=>f.tabs)).length==="+str(count+2))
            print("PASS opening the original synced card or a separate new card")
            b("m.library.open('Received')")
            wait(b, "document.querySelector('.kl-received')")
            b("document.querySelector('.kl-received [aria-label=\"Remove from Received\"]').click()")
            wait(b, "!document.querySelector('.kl-received')")
            assert not inbox(b)
            print("PASS offline card send, notification, Received and removal")
        with browser(root / "laptop", purge=False) as b:
            connect(b, "Laptop")
            assert not inbox(b)
            b("document.querySelector('#card-settings').click();document.querySelector('[aria-controls=settings-sync]').click()")
            wait(b, "document.querySelector('.sync-test-link:enabled')")
            b("document.querySelector('.sync-test-link').click()")
            wait(a, "document.querySelector('.kl-delivery')")
            assert [x["title"] for x in inbox(a)] == ["Kivo test link"]
            print("PASS no redelivery on restart and automatic reverse test link")
            wait(b, "document.querySelector('.sync-hide-peer:enabled')")
            b("document.querySelector('.sync-hide-peer').click()")
            wait(b, "document.querySelector('#sync-review[open]')")
            b("document.querySelector('#sync-review footer button.primary').click()")
            wait(b, "m.folderSync.devices().length===0")
            # The recipient disappears before the mailbox write and the
            # resulting sync retry finish. Wait for the actionable state.
            wait(b, """[...document.querySelectorAll('#settings-sync button:enabled')]
                .some(x=>x.textContent.startsWith('Show forgotten')) && !m.folderSync.status""")
            assert b("return m.folderSync.deliveryHelp().includes('Show forgotten devices')"), b("return m.folderSync.deliveryHelp()")
            b("""[...document.querySelectorAll('#settings-sync button')]
                .find(x=>x.textContent.startsWith('Show forgotten')).click()""")
            wait(b, "m.folderSync.devices().length===1")
            print("PASS forget and restore a peer")
            with browser(root / "third") as c:
                connect(c, "Third")
                wait(a, "m.folderSync.devices().length===2")
                run(a, """const {PlacesUtils:p}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
                    await p.bookmarks.insert({parentGuid:p.bookmarks.unfiledGuid,
                      url:'https://example.invalid/bookmark',title:'Shared bookmark'});""")
                a("m.library.open('Bookmarks')")
                wait(a, "[...document.querySelectorAll('.kl-tile')].some(t=>t.textContent.includes('Shared bookmark'))")
                a("""[...document.querySelectorAll('.kl-tile')].find(t=>t.textContent.includes('Shared bookmark'))
                     .querySelector('.kl-cover').click();
                     document.querySelector('#library-form [aria-label="Send to device…"]').click()""")
                wait(a, "document.querySelectorAll('.kl-send').length===3")
                a("document.querySelectorAll('.kl-send')[2].click()")
                for js in (b,c):
                    wait(js, "document.querySelector('.kl-delivery')")
                    assert [x["title"] for x in inbox(js)] == ["Shared bookmark"]
                assert len(inbox(a))==1
                print("PASS bookmark sent to all other devices")
