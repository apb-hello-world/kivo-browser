"""Use a disposable profile, local test bytes and the real update verification code."""
import json
import tempfile
import subprocess
import sys
from pathlib import Path
from storage_test import demo, browser, run, wait
from first_launch_test import select_runtime

stage=Path(sys.argv[1]).resolve()
select_runtime(stage)
demo.SITES=[]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    installer=root/'fixture.txt'
    installer.write_bytes(b'test-data')
    script=demo.ROOT/'packaging/update.ps1'
    subprocess.run(['pwsh','-NoProfile','-File',str(script),'-Machine','-Stage',str(stage),
                    '-Installer',str(installer)],check=True,creationflags=subprocess.CREATE_NO_WINDOW)
    text=installer.with_suffix('.txt.manifest').read_text()
    config=(stage/'update.conf').read_text()
    old=config.split('|')
    old[3]='20000101000000'
    with browser(root/'profile') as js:
        js("""window.up=ChromeUtils.importESModule("chrome://browser/content/KivoUpdate.sys.mjs");
            window.fixture="""+json.dumps([config,'|'.join(old),text,str(root/'updates')]))
        assert run(js,"""const [config,old,text,folder]=fixture;
            const verify=t=>up.verifyManifest(window.crypto,old,t);
            if(!await verify(text)||await up.verifyManifest(window.crypto,config,text)||
               await verify(text.replace("machine","user"))||await verify(text.replace("|9|","|8|")))return false;
            const get=async url=>new Response(url.endsWith(".manifest")?text:"test-data");
            if(await up.download(config,folder,get)!=="current")return false;
            if(await up.download(old,folder,async()=>new Response(null,{status:503})))return false;
            if(await up.download(old,folder,get)!=="staged")return false;
            return await IOUtils.readUTF8(PathUtils.join(folder,"pending"))===text""")
        print("PASS signature, replay, scope, modified manifest and streamed download")
        assert run(js,"""const [,old,text,folder]=fixture;
            try{await up.download(old,folder+"-bad",async url=>new Response(url.endsWith(".manifest")?text:"otherdata"));}
            catch(e){return !await IOUtils.exists(PathUtils.join(folder+"-bad","pending"));}
            return false""")
        print("PASS invalid package did not publish a restart marker")
        assert run(js,"""const [,old,text,folder]=fixture;
            let requests=0;
            await up.download(old,folder+"-large",async()=>{
                requests++;
                return new Response(new ReadableStream({start(c){
                    c.enqueue(new Uint8Array(400));c.enqueue(new Uint8Array(113));c.close();
                }}))
            });
            if(requests!==1||await IOUtils.exists(folder+"-large"))return false;
            for(const content of ["short","more than nine bytes"]){
                const dest=folder+"-partial";
                try{await up.download(old,dest,async url=>new Response(url.endsWith(".manifest")?text:content));return false;}
                catch{if((await IOUtils.getChildren(dest)).length)return false;}
            }
            return true""")
        print("PASS bounded streamed manifest, partial and oversized package cleanup")
