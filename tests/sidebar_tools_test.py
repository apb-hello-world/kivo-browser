"""Exercise Firefox's real toolbar widgets with a temporary popup extension."""
import json
from pathlib import Path
import tempfile
import time
from storage_test import browser, demo, wait

demo.use_staged_runtime()


def install(js, tmp, name):
    addon = Path(tmp) / name
    addon.mkdir()
    manifest = dict(manifest_version=2, name=name, version="1.0",
                    browser_action=dict(default_popup="test.html"),
                    browser_specific_settings=dict(gecko=dict(id=name+"@footer.example")))
    (addon/"manifest.json").write_text(json.dumps(manifest))
    (addon/"test.html").write_text("<p>Sidebar test</p>")
    js.call("Addon:Install", path=str(addon), temporary=True)
    js(f"CustomizableUI.addWidgetToArea('{name}_footer_example-browser-action','nav-bar')")


with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)/"profile") as js:
        js("""window.resizeTo(1060,800);m.closeOverview();
          window.q=s=>document.querySelector(s);
          window.shelf=q('.side-browser-tools');
          window.side=q('#pins-sidebar');
          window.menu=q('#PanelUI-menu-button');
          window.account=q('#fxa-toolbar-menu-button');
          window.puzzle=q('#unified-extensions-button');
          window.tools=()=>[...document.querySelectorAll('[data-kivo-tool=visible]')];
          window.hit=b=>{
            const r=b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          };
          window.aligned=()=>{
            const r=shelf.getBoundingClientRect(),items=tools();
            return items.length>=3 && items.every(b=>{
              const t=b.getBoundingClientRect();
              return t.top>=r.top && t.bottom<=r.bottom+1 && hit(b) &&
                t.left>=r.left-1 && t.right<=r.right+1;
            });
          };
          window.press=(b,button=0)=>{
            const r=b.getBoundingClientRect();
            for(const type of ['mousemove','mousedown',...(button?['contextmenu']:[]),'mouseup'])
              window.synthesizeMouseEvent(type,r.x+r.width/2,r.y+r.height/2,
                {button,clickCount:1},{isDOMEventSynthesized:true});
          };""")
        install(js, tmp, "first")
        js("window.pin=q('#first_footer_example-browser-action')")
        wait(js, "aligned()&&tools().includes(pin)")
        js("window.gear=q('#card-settings')")
        assert js("""return shelf.contains(gear)&&hit(gear)&&
            gear.getBoundingClientRect().right<=account.getBoundingClientRect().left+1""")
        js("press(gear)")
        wait(js,"q('#card-options:popover-open')")
        js("q('#card-options').hidePopover()")
        for button, popup, mouse in [
            ("menu", "appMenu-popup", 0),
            ("account", "customizationui-widget-panel", 0),
            ("pin", "customizationui-widget-panel", 0),
            ("pin", "toolbar-context-menu", 2),
        ]:
            js(f"press({button},{mouse})")
            wait(js, f"q('#{popup}')?.state==='open'")
            if popup == "customizationui-widget-panel":
                assert js(f"return {button}.contains(q('#{popup}').anchorNode)")
            js(f"q('#{popup}').hidePopup()")
            wait(js, f"!q('#{popup}') || q('#{popup}').state==='closed'")
        print("PASS native menu, profile, extension popup and extension context menu", flush=True)

        js("CustomizableUI.addWidgetToArea(pin.id,CustomizableUI.AREA_ADDONS)")
        wait(js, "aligned()&&!pin.hasAttribute('data-kivo-tool')")
        js("press(puzzle)")
        wait(js, "gUnifiedExtensions.isPanelOpen()")
        js("gUnifiedExtensions.panel.hidePopup()")
        wait(js, "!gUnifiedExtensions.isPanelOpen()")
        js("CustomizableUI.addWidgetToArea(pin.id,'nav-bar')")
        wait(js, "aligned()&&tools().includes(pin)")
        js("q('.kl-tabs button:last-child').click()")
        wait(js, "aligned()&&side.hasAttribute('data-library')")
        js("q('.kl-tabs button').click();m.navigationActions.sidebar()")
        wait(js, "side.hidden&&!tools().length&&hit(pin)&&hit(menu)&&menu.getBoundingClientRect().y<55")
        assert js("return q('#flow-dock').contains(gear)")
        js("""m.navigationActions.sidebar();
          Services.prefs.setCharPref('cardbrowser.navigation.side','Right');
          side.style.setProperty('--tree-width','240px');
          q('#cards-dock').style.width='240px';""")
        wait(js,"aligned()&&shelf.getBoundingClientRect().x>500")
        print("PASS unpin, extensions panel, repin, Library, folded sidebar and right edge", flush=True)
        for name in ("second", "third", "fourth", "fifth", "sixth"):
            install(js, tmp, name)
        wait(js, "aligned()&&q('.side-next-tools').clientWidth")
        js("""window.seen=new Set();
          window.record=()=>tools().forEach(b=>{if(b.dataset.extensionid)seen.add(b.id)});
          record()""")
        for _ in range(6):
            js("q('.side-next-tools').click();record()")
            assert js("return aligned() && hit(gear) && hit(q('.side-next-tools'))")
        assert js("return seen.size") == 6
        js("window.resizeTo(750,700)")
        wait(js, "aligned()&&innerWidth<=750")
        js("m.navigationActions.sidebar()")
        wait(js, """side.hidden && hit(menu) && hit(puzzle) && q('#urlbar-container').clientWidth>=150 &&
             q('#nav-bar-customization-target').scrollWidth<=q('#nav-bar-customization-target').clientWidth""")
        js("m.navigationActions.sidebar()")
        wait(js, "aligned()&&document.querySelectorAll('[data-kivo-tool][data-extensionid]').length===6")
        js("""Services.prefs.setCharPref('cardbrowser.navigation.behavior','Auto-hide');
              m.updateNavigation();m.showLibrarySidebar()""")
        wait(js,"aligned()")
        js("press(menu)")
        wait(js, "q('#appMenu-popup').state==='open'")
        js("side.onpointerleave()")
        time.sleep(.55)
        assert js("return !side.hidden && aligned()")
        js("q('#appMenu-popup').hidePopup();Services.prefs.setBoolPref('cardbrowser.unifiedToolbar',false)")
        wait(js,"!tools().length&&hit(menu)&&menu.getBoundingClientRect().y<55")
        print("PASS overflow, auto-hide and classic toolbar")
