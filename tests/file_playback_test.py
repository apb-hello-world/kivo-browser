"""Muted local MP4 playback, metadata and Float controls in a disposable profile."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from storage_test import browser, demo, wait, run

demo.PREFS += 'user_pref("media.volume_scale","0.0");\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as temp:
    root = Path(temp)
    if len(sys.argv) > 1:
        sample = Path(sys.argv[1]).resolve(strict=True)
    else:
        sample = root / "fixture.mp4"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                        "testsrc2=size=320x240:rate=24", "-t", "6", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", str(sample)], check=True)
    with browser(root / "test") as js:
        assert run(js, """const f=await window.File.createFromFileName(""" + json.dumps(str(sample)) + """);
          const [n]=await m.files.add([f],null,gBrowser.selectedTab);
          window.sample=n;return n.asset.size""") == sample.stat().st_size
        wait(js, "document.querySelector('.file-play')")
        js("document.querySelector('.file-play').click()")
        wait(js, "document.querySelector('.canvas-file video')?.currentTime>0")
        run(js, "await m.files.open(window.sample);return true")
        wait(js, "document.querySelector('.file-dialog video')?.videoWidth>0")
        dims = js("""const v=document.querySelector('.file-dialog video');
          const dims=v.videoWidth+' × '+v.videoHeight;
          document.querySelector('.file-dialog').close();
          m.files.commands(sample).find(([label])=>label==='File info')[1]();return dims""")
        wait(js, "document.querySelector('.file-info')?.textContent.includes(" + json.dumps(dims) + ")")
        wait(js, "document.querySelector('.file-info')?.textContent.includes('Verified')")
        print("PASS Canvas playback, preview, local verification and dimensions", dims)
        js("""document.querySelector('.file-info').close();m.openFloat();
            window.f=m.floatWindow;window.q=s=>f.document.querySelector(s);""")
        wait(js, "q('#float-launcher')")
        js("q('#float-launcher').click()")
        wait(js, "q('#float-browse input')")
        js("""const search=q('#float-browse input');search.value=' ';
            search.dispatchEvent(new f.Event('input'));""")
        wait(js, "q('#float-browse section>button img')")
        js("""const input=q('#float-browse input');input.value=sample.title;
            input.dispatchEvent(new f.Event('input'));
            [...f.document.querySelectorAll('#float-browse section>button')].find(b=>b.textContent.endsWith('File')).click()""")
        wait(js, "q('#float-detail video')?.videoWidth>0")
        js("const v=q('#float-detail video');v.muted=true;v.play()")
        wait(js, "q('#float-detail video').currentTime>0")
        before = js("return gBrowser.tabs.length")
        js("""f.dispatchEvent(new f.KeyboardEvent('keydown',{ctrlKey:true,key:'t',bubbles:true,cancelable:true}))""")
        wait(js, "m.floatViews.size===1 && [...m.floatViews][0].document.getElementById('float-keep')")
        assert js("""const next=[...m.floatViews][0];const ok=!f.closed&&next.gBrowser.selectedBrowser.currentURI.spec==='about:blank';
            next.close();f.close();return ok && gBrowser.tabs.length===""" + str(before))
        print("PASS Float icons, MP4 playback and Ctrl+T opens an independent Float")
