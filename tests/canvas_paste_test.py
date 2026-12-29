"""Test the isolated headless clipboard, Mac menu commands and toolbar shift."""
from storage_test import demo,browser,run,wait
from pathlib import Path
import tempfile,time,sys
demo.SITES=['https://example.invalid/one']
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT) as t,browser(Path(t)/'test') as js:
    time.sleep(1)
    if sys.platform=="darwin":
        geometry=js("""const tool=document.querySelector('#navigator-toolbox');
        tool.style.setProperty('--fullscreen-menubar-shift','39px');tool.classList.add('fullscreen-floating-toolbox');tool.style.translate='0 39px';
        const firstTool=document.documentElement.hasAttribute('kivo-context')?'#kivo-context':'#back-button';
        return ['#sidebar-button',firstTool,'#navigator-toolbox','#cards-dock','#tabbrowser-tabpanels'].map(s=>{let r=document.querySelector(s).getBoundingClientRect();return [s,r.x,r.right,r.y,r.bottom]})""")
        print('GEO',geometry)
        assert geometry[0][2]<=geometry[1][1] and geometry[2][4]==geometry[3][3]==geometry[4][3]
        wait(js,"""(()=>{const box=s=>document.querySelector(s).getBoundingClientRect();
            const shelf=box('.side-browser-tools'),profile=box('#fxa-toolbar-menu-button');
            return profile.width>0 && profile.top>=shelf.top-1 && profile.bottom<=shelf.bottom+1 &&
              document.querySelector('#fxa-toolbar-menu-button').contains(document.elementFromPoint(
                profile.x+profile.width/2,profile.y+profile.height/2));})()""")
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
    js("""const tile=document.querySelector('.canvas-file');
        tile.dispatchEvent(new window.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));""")
    wait(js,"document.querySelector('#canvas-menu:popover-open')")
    assert js("""const menu=document.querySelector('#canvas-menu');
        const copy=[...menu.querySelectorAll('button')].some(b=>b.textContent==='Copy image');
        menu.hidePopover();
        return copy && !m.files.canCopyImage({asset:{name:'movie.mp4'}})""")
    assert run(js,"""
        const src='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="80"><rect width="100%" height="100%" fill="red"/></svg>';
        const [item]=await m.files.add([new window.File([src],'Artwork.svg')]);
        const copy=async n=>{
            await m.files.commands(n).find(([name])=>name==='Copy image')[1]();
            const tr=Cc['@mozilla.org/widget/transferable;1'].createInstance(Ci.nsITransferable);
            tr.init(null);tr.addDataFlavor('image/png');
            Services.clipboard.getData(tr,Ci.nsIClipboard.kGlobalClipboard,window.browsingContext.currentWindowContext);
            const result={};
            tr.getTransferData('image/png',result);
            const bin=Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
            bin.setInputStream(result.value.QueryInterface(Ci.nsIInputStream));
            const header=new ArrayBuffer(24);
            bin.readArrayBuffer(24,header);
            const view=new DataView(header);
            return [view.getUint32(16),view.getUint32(20)];
        };
        const original=m.noteBoxes().find(n=>n!==item);
        return [await copy(item),await copy(original)];
    """)==[[1200,80],[12,10]]
    print("PASS image context menu and full-size SVG and PNG clipboard copies")
    assert run(js,"""
        const file=Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
        file.initWithPath(PathUtils.join(PathUtils.profileDir,'saved.svg'));
        let result=Ci.nsIFilePicker.returnCancel;
        const picker={file,init(){},appendFilters(){},open(callback){callback.done(result);},
          QueryInterface:ChromeUtils.generateQI(['nsIFilePicker'])};
        Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(
          Services.uuid.generateUUID(),'Test save picker','@mozilla.org/filepicker;1',{
            createInstance(iid){return picker.QueryInterface(iid)},
            QueryInterface:ChromeUtils.generateQI(['nsIFactory'])});
        const n=m.noteBoxes().find(x=>x.asset.name==='Artwork.svg');
        const save=m.files.commands(n).find(([label])=>label.startsWith('Save a copy'))[1];
        const notice=()=>[...m.library.activityStack.children].find(row=>row.textContent.includes('Copy saved'));
        await save();
        if(notice()||await IOUtils.exists(file.path))return false;
        result=Ci.nsIFilePicker.returnOK;
        await save();
        const row=notice();
        if(!row?.textContent.includes('saved.svg')||!row.querySelector('[title="Show in folder"]'))return false;
        row.querySelector('[title="Dismiss"]').click();
        return !notice() && await IOUtils.computeHexDigest(file.path,'sha256')===n.asset.hash;
    """)
    print("PASS save cancellation, original file bytes and dismissible folder notice")
