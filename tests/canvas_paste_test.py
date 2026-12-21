"""Test the isolated headless clipboard, Mac menu commands and toolbar shift."""
from storage_test import demo,browser
from pathlib import Path
import tempfile,time,sys
if sys.platform=="darwin":demo.EXE=demo.ROOT/'Kivo.app/Contents/MacOS/Kivo'
demo.SITES=['https://example.invalid/one']
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT) as t,browser(Path(t)/'test') as js:
    time.sleep(1)
    if sys.platform=="darwin":
        geometry=js("""const tool=document.querySelector('#navigator-toolbox');
        tool.style.setProperty('--fullscreen-menubar-shift','39px');tool.classList.add('fullscreen-floating-toolbox');tool.style.translate='0 39px';
        return ['#sidebar-button','#fxa-toolbar-menu-button','#navigator-toolbox','#cards-dock','#tabbrowser-tabpanels'].map(s=>{let r=document.querySelector(s).getBoundingClientRect();return [s,r.x,r.right,r.y,r.bottom]})""")
        print('GEO',geometry)
        assert geometry[0][2]==geometry[1][1] and geometry[2][4]==geometry[3][3]==geometry[4][3]
        js("""let t=document.querySelector('#navigator-toolbox');t.style.translate='';t.classList.remove('fullscreen-floating-toolbox');t.style.removeProperty('--fullscreen-menubar-shift')""")
        for item in ['bookmarksShowAll','menu_showAllHistory','menu_openDownloads']:
            js("document.getElementById('"+item+"').doCommand()")
            time.sleep(.4)
            print('MENU',item,js("return [m.library.expanded,document.querySelector('#kivo-library h1')?.textContent,document.querySelector('.kl-main h1')?.textContent]"))
            assert js("return document.querySelector('#kivo-library h1')?.textContent")==dict(bookmarksShowAll='Bookmarks',menu_showAllHistory='History',menu_openDownloads='Downloads')[item]
        js('m.library.close()')
        js("document.getElementById('menu_settings').doCommand()")
        assert js("return document.querySelector('#card-options').matches(':popover-open')")
        js("document.querySelector('#card-options').hidePopover()")
        js("""Array.from(document.querySelectorAll('#menu_ToolsPopup menuitem')).find(i=>i.label==='Kivo Sync…').doCommand()""")
        assert js("return document.querySelector('#card-options').matches(':popover-open') && !document.querySelector('#settings-sync').hidden")
        js("document.querySelector('#card-options').hidePopover();document.activeElement.blur()")
    js('m.restoreCamera({zoom:1,x:-300,y:-300})')
    time.sleep(.7)
    print('CLIP',js("""if(!Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).isHeadless)throw Error('requires isolated headless clipboard');
    const canvas=document.createElementNS('http://www.w3.org/1999/xhtml','canvas');
    canvas.width=12;canvas.height=10;
    const data=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
    const image=Cc['@mozilla.org/image/tools;1'].getService(Ci.imgITools).decodeImageFromArrayBuffer(data.buffer,'image/png');
    const tr=Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
    tr.init(null);tr.setTransferData('application/x-moz-nativeimage',image);
    Services.clipboard.setData(tr,null,Ci.nsIClipboard.kGlobalClipboard);
    const deck=gBrowser.tabpanels,r=deck.getBoundingClientRect();
    window.synthesizeMouseEvent('mousemove',r.left+40,r.top+40,{button:0,buttons:0});
    return [m.camera().zoom,deck.hasAttribute('data-page-view'),document.activeElement.id,Services.clipboard.hasDataMatchingFlavors(['image/png'],Ci.nsIClipboard.kGlobalClipboard)]"""))
    time.sleep(.2)
    print('KEY',js("""const tip=Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
    tip.beginInputTransactionForTests(window);
    const mod=Services.appinfo.OS==='Darwin'?'Meta':'Control';
    const ev=(key,code)=>new window.KeyboardEvent('',{key,code});
    window.addEventListener('keydown',e=>window.testKey=[e.code,e.metaKey,e.ctrlKey,e.defaultPrevented],true);
    tip.keydown(ev(mod,mod+'Left'));tip.keydown(ev('v','KeyV'));tip.keyup(ev('v','KeyV'));tip.keyup(ev(mod,mod+'Left'));
    return [gBrowser.tabpanels.parentElement.matches(':hover'),document.querySelector('browser:hover')?.id,window.testKey,document.querySelector(':popover-open')?.id]"""))
    time.sleep(1)
    print('PASTE',js("return [document.querySelectorAll('.canvas-file').length,Services.console.getMessageArray().filter(x=>/files.js|library.js/.test(x.message)).slice(-2).map(x=>x.message.slice(0,200))]"))
    assert js("return document.querySelectorAll('.canvas-file').length===1")
