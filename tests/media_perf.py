"""Exercise real attachment import, media playback and cleanup in a disposable profile."""
import json
from pathlib import Path
import struct
import subprocess
import tempfile
import time
import wave
import zlib

from storage_test import browser, demo, run, wait


def chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def fixtures(root):
    # Large decoded surfaces with small, deterministic source files.
    header = chunk(b"IHDR", struct.pack(">IIBBBBB", 3840, 2160, 8, 2, 0, 0, 0))
    for i in range(8):
        pixels = b"".join(b"\0" + bytes((20 * i, y % 256, 180)) * 3840 for y in range(2160))
        png = b"\x89PNG\r\n\x1a\n" + header + chunk(b"IDAT", zlib.compress(pixels, 1)) + chunk(b"IEND", b"")
        (root / f"large-{i}.png").write_bytes(png)
        (root / f"vector-{i}.svg").write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800">'
            f'<circle cx="600" cy="400" r="{300+i}" fill="green"/></svg>', encoding="utf-8")
    (root / "data.bin").write_bytes(bytes(range(256)) * 32768)
    with wave.open(str(root / "quiet.wav"), "wb") as audio:
        audio.setparams((1, 2, 8000, 0, "NONE", "NONE"))
        audio.writeframes(bytes(16000 * 12))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "testsrc2=s=640x360:r=24:d=6", "-c:v", "libvpx", "-deadline", "realtime",
                    str(root / "clip.webm")], check=True)
    return sorted(root.iterdir()) + [root / "large-0.png"]


def instrument(js):
    js("""
        m.closeOverview();
        const mem=Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
        window.heapMiB=()=>Math.round(mem.heapAllocated/1048576);
        window.residentMiB=()=>Math.round(mem.residentFast/1048576);
        window.urls=new Set();
        window.created=0;
        window.peakUrls=0;
        const api=window.URL,create=api.createObjectURL,revoke=api.revokeObjectURL;
        api.createObjectURL=(...args)=>{
            const url=create.apply(api,args);
            urls.add(url);
            window.created++;
            window.peakUrls=Math.max(window.peakUrls,urls.size);
            return url;
        };
        api.revokeObjectURL=url=>{urls.delete(url);revoke.call(api,url);};
        window.frame=()=>new Promise(resolve=>window.requestAnimationFrame(()=>resolve()));
        window.tiles=()=>[...document.querySelectorAll("#canvas-notes .canvas-file")];
        window.measureMedia=async work=>{
            const initial=heapMiB(),start=performance.now(),resident=residentMiB();
            let peak=initial,peakResident=resident,last=start,gap=0,running=true;
            function sample(){
                const now=performance.now();
                peak=Math.max(peak,heapMiB());
                peakResident=Math.max(peakResident,residentMiB());
                gap=Math.max(gap,now-last);
                last=now;
                if(running)window.requestAnimationFrame(sample);
            }
            sample();
            try{
                const extra=await work(start);
                running=false;
                await frame();
                return {...extra,elapsed:Math.round(performance.now()-start),initial,peak,resident,peakResident,
                        gap:Math.round(gap),peakUrls,created,live:urls.size};
            }finally{running=false;}
        };
    """)


def cold_previews(profile, paths):
    # Restores and Sync supply originals without local thumbnails.
    with browser(profile) as js:
        instrument(js)
        js("window.paths=" + json.dumps([str(p) for p in paths if p.suffix in {".png", ".webm"}]))
        result = run(js, """
            const assets=[];
            for(const path of paths){
                const file=await window.File.createFromFileName(path);
                const bytes=new Uint8Array(await file.arrayBuffer());
                assets.push({hash:await m.files.store(bytes),name:file.name,size:file.size});
            }
            const get=()=>Promise.all(assets.map(a=>m.files.preview(a)));
            let cold;
            const result=await measureMedia(async()=>{cold=await get();});
            const warm=await get();
            return {...result,reused:created===result.created && cold.every((url,i)=>url && url===warm[i])};
        """)
        print("Cold previews", result, flush=True)
        assert result["reused"] and not result["live"]


def check_orientation(js, root):
    # A phone photo with EXIF orientation 6 should display in portrait.
    path = root / "rotated.jpg"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i",
                    "color=c=red:s=320x180", "-frames:v", "1", str(path)], check=True)
    jpeg = path.read_bytes()
    exif = b"Exif\0\0II" + struct.pack("<HIHHHIII", 42, 8, 1, 0x112, 3, 1, 6, 0)
    path.write_bytes(jpeg[:2] + b"\xff\xe1" + struct.pack(">H", len(exif)+2) + exif + jpeg[2:])
    dimensions = run(js, "const path=" + json.dumps(str(path)) + """;
        const [card]=await m.files.add([await window.File.createFromFileName(path)]);
        const img=new window.Image();
        img.src=await m.files.preview(card.asset);
        await img.decode();
        return [img.naturalWidth,img.naturalHeight,card.asset.ratio];
    """)
    assert dimensions == [180, 320, 180/320], dimensions
    print("PASS rotated JPEG orientation")


def exercise(root):
    paths = fixtures(root)
    cold_previews(root / "cold", paths)
    with browser(root / "profile") as js:
        instrument(js)
        js("window.paths=" + json.dumps(list(map(str, paths))))
        result = run(js, """
            const files=await Promise.all(paths.map(p=>window.File.createFromFileName(p)));
            const ready=()=>tiles().length===files.length && tiles().every(el=>{
                const img=el.querySelector("img");
                return img ? img.naturalWidth>0 : ["audio","application"].includes(el.dataset.kind);
            });
            return measureMedia(async start=>{
                window.batch=await m.files.add(files);
                const added=Math.round(performance.now()-start);
                let stable=0;
                while(stable<3){
                    await frame();
                    stable=ready()?stable+1:0;
                }
                return {added};
            });
        """)
        print("Import", result, flush=True)
        for file in set(paths):
            file.unlink()
        assert js("return m.files.unique({notes:batch}).length") == len(paths) - 1
        assert run(js, """
            const binary=batch.find(n=>n.title==="data.bin");
            return (await m.files.read(binary.asset)).length===8388608;
        """)
        assert js("""return tiles().every(el=>{
            const img=el.querySelector("img");
            if(el.note.title.endsWith(".png"))return img?.naturalWidth===768;
            if(el.note.title.endsWith(".svg"))return img?.naturalWidth===1200;
            return true;
        })""")
        print("PASS duplicate, original bytes, raster previews and SVGs")
        js("""
            const note={id:"scratch",title:"Scratch",body:"",space:m.activeSpace().id,
                        x:8000,y:8000,w:384,h:256};
            m.canvasItems.all().push(note);
            m.canvasItems.save();
        """)
        wait(js, 'document.querySelector("#canvas-notes article[title=Scratch]")')
        js("""
            window.sound=document.querySelector(".canvas-file audio");
            sound.muted=true;
            sound.play();
            document.querySelector(".canvas-file .file-play").click();
        """)
        wait(js, 'sound.currentTime>0 && document.querySelector(".canvas-file video")?.currentTime>0')
        print("Before edits", js("return [created,urls.size,tiles().length,heapMiB(),residentMiB()]"))
        result = run(js, """
            const note=m.canvasItems.all().find(n=>n.id==="scratch");
            const original=new Set(tiles()),video=document.querySelector(".canvas-file video");
            const before=created,begin=performance.now(),duration=[];
            for(let i=0;i<20;i++){
                const start=performance.now();
                note.body+="a";
                m.canvasItems.bodyChanged(note);
                await frame();
                await frame();
                duration.push(performance.now()-start);
            }
            await frame();
            await frame();
            return {elapsed:Math.round(performance.now()-begin),slowestEdit:Math.round(Math.max(...duration)),
                retained:tiles().filter(el=>original.has(el)).length,created:created-before,
                sound:sound.isConnected&&!sound.paused,video:video.isConnected&&!video.paused,
                live:urls.size,heap:heapMiB(),resident:residentMiB()};
        """)
        print("20 unrelated edits", result, flush=True)
        assert result["video"] and result["sound"]
        assert result["retained"] == len(paths) and not result["created"]
        assert result["live"] == 10  # Eight SVGs, one audio and one video.
        for _ in range(5):
            js('m.files.open(batch.find(n=>n.title==="large-0.png"))')
            wait(js, 'document.querySelector(".file-dialog img")?.naturalWidth===3840')
            js('document.querySelector(".file-dialog").close()')
            wait(js, '!document.querySelector(".file-dialog")')
        # A retained tile must still respond to a changed title or file.
        js("""
            window.first=batch.find(n=>n.title==="large-0.png");
            first.title="Updated";
            m.canvasItems.save();
        """)
        wait(js, 'tiles().find(el=>el.note===first)?.querySelector("strong").textContent==="Updated"')
        js("""
            first.asset=batch.find(n=>n.title==="vector-0.svg").asset;
            m.canvasItems.save();
        """)
        wait(js, 'tiles().find(el=>el.note===first)?.querySelector("img")?.naturalWidth===1200')
        assert js("return tiles().every((el,i)=>el.note===batch[i])")
        print("PASS playback continuity, title and source replacement, stacking order")
        js("""
            for(const n of batch)n.archived=true;
            m.canvasItems.save();
            delete window.sound;
        """)
        wait(js, "!tiles().length && !urls.size")
        print("After removal", js("return [heapMiB(),residentMiB(),urls.size]"), flush=True)
        time.sleep(3)
        print("After 3s idle", js("return [heapMiB(),residentMiB(),urls.size]"), flush=True)
        print("After explicit memory pressure", run(js, """
            const mem=Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
            await new Promise(resolve=>mem.minimizeMemoryUsage(()=>resolve()));
            return [heapMiB(),residentMiB(),urls.size];
        """))
        assert js("return !m.storageError && !m.database.error && !urls.size")
        print("PASS media removal and URL cleanup")
        check_orientation(js, root)


if __name__ == "__main__":
    demo.SITES = ["about:blank"]
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1",true);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        exercise(Path(tmp))
