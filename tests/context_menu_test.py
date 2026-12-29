"""Preview 38. Sidebar commands and remembered pin order in disposable profiles."""
import tempfile, json, time, base64, os
from pathlib import Path
from storage_test import browser, demo, wait, run

demo.use_staged_runtime()

demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'

def shot(js,name):
    if os.getenv("KIVO_SHOTS"):
        Path("dist/menu-"+name+".png").write_bytes(base64.b64decode(
            js.call("WebDriver:TakeScreenshot",full=False)["value"]))

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    profile=Path(tmp)/"menus"
    with browser(profile) as js:
        js("""m.closeOverview();window.q=s=>document.querySelector(s);
          window.menu=node=>node.dispatchEvent(new window.MouseEvent("contextmenu",
            {bubbles:true,cancelable:true,button:2,clientX:210,clientY:160}));
          window.cmd=id=>q('#card-menu:popover-open [data-action='+id+']');
          window.entry=name=>[...document.querySelectorAll('.kl-entry')].find(b=>
            (b.libraryEntry.group||b.libraryEntry.key)===name);""")
        wait(js,"q('.side-flow') && q('.nav-card')")
        js("menu(q('.side-flow'))")
        shot(js,"flow")
        assert js("return cmd('float').getBoundingClientRect().height>0")
        assert js("return !!cmd('settings') && !!cmd('default') && !!cmd('fold')")
        js("cmd('default').click();menu(q('.side-flow'));cmd('settings').click()")
        wait(js,"m.defaultFlow()===q('.side-flow').flow && q('#fly-settings:popover-open')")
        js("q('#fly-settings').hidePopover();menu(q('.nav-card'))")
        shot(js,"card")
        assert js("return !!cmd('layout') && !cmd('dimensions') && !cmd('sidebar')")
        js("cmd('layout').click();cmd('dimensions').click()")
        wait(js,"q('#card-menu form')")
        js("q('#card-menu').hidePopover();m.library.open('Bookmarks')")
        wait(js,"entry('Trash')")
        for key in ["Bookmarks","Read later","Downloads","History","Media","Routing","Saved flows","Notes","Files","Trash"]:
            assert js("menu(entry("+json.dumps(key)+"));return !!q('#card-menu:popover-open .choice')")
            js("q('#card-menu').hidePopover()")
        # All Containers offers filtering. Clearing a history is scoped to a container.
        assert js("menu(entry('History'));return !!cmd('history') && !cmd('clear')")
        js("""q('#card-menu').hidePopover();
          const picker=q('.kl-identity');picker.value='0';picker.onchange()""")
        wait(js,"q('.kl-identity').value==='0' && entry('History')")
        js("menu(entry('History'));cmd('clear').click()")
        wait(js,"q('#library-form')")
        js("""q('#library-form').close();menu(entry('Bookmarks'));cmd('new').click();
          q('#library-form[open] input').value='Examples';q('#library-form[open] .kl-primary').click()""")
        wait(js,"entry('Examples') && !q('#library-form')")
        js("""menu(entry('Examples'));cmd('rename').click();
          q('#library-form input').value='Renamed';q('#library-form .kl-primary').click()""")
        wait(js,"entry('Renamed') && !q('#library-form')")
        js("menu(entry('Renamed'));cmd('delete').click();q('#library-form .kl-primary').click()")
        wait(js,"!entry('Renamed')")
        js("""m.library.open('Read later');q('aside .kl-primary').click();
          q('#library-form input[type=url]').value='https://queue.invalid/';
          q('#library-form .kl-primary').click()""")
        wait(js,"q('.kl-tile') && !q('#library-form')")
        js("menu(entry('Read later'));cmd('default').click()")
        js("menu(entry('Read later'));cmd('clear').click();q('#library-form .kl-primary').click()")
        wait(js,"!q('.kl-tile') && !q('#library-form')")
        assert run(js,"""const {PlacesUtils}=ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
          return !!await PlacesUtils.bookmarks.fetch({url:'https://queue.invalid/'})""")
        js("menu(entry('Trash'));cmd('settings').click()")
        wait(js,"q('#trash-days').getClientRects().length")
        print("PASS card layout, flow settings and Library context actions")
        expected=js("""q('#card-options').hidePopover();m.library.close();
          const tabs=m.flows.flatMap(f=>f.tabs).slice(0,3);
          for(const t of tabs)if(!m.isPinned(t))m.togglePin(t);
          m.reorderPins(m.workspacePins().map(pinTab=>({pinTab})),2,1);
          const order=m.workspacePins();m.togglePin(order[1]);
          m.cardGroups.setPinVisible(order[0],true);m.save();
          return order.map(m.identity)""")
        assert len(expected)>=3
        time.sleep(1)
    with browser(profile) as js:
        actual=js("""const middle=m.flows.flatMap(f=>f.tabs).find(t=>m.identity(t)==="""+
                  json.dumps(expected[1])+""");
          if(!middle||m.isPinned(middle))return null;
          m.togglePin(middle);return m.workspacePins().map(m.identity)""")
        assert actual==expected,(actual,expected)
        assert js("""const [visible,repinned,hidden]=m.workspacePins();
          return !m.cardGroups.pinHidden(visible) && m.cardGroups.pinHidden(repinned) &&
            m.cardGroups.pinHidden(hidden) && !document.querySelector('.qa-tip') &&
            Services.prefs.getBoolPref('kivo.pins.explainedCanvas',false)""")
        print("PASS reorder, unpin, restart, repin with duplicate URLs")
