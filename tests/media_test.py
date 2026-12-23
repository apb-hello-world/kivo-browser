"""Use generated local media to check rendered previews in an isolated browser."""
from storage_test import browser,demo,wait,run
import tempfile,time,json,subprocess,wave
from pathlib import Path
demo.PREFS+='user_pref("cardbrowser.navigation.behavior","Always open");\n'

def pdf():
    content=b'1 0 0 rg 0 0 400 500 re f'
    out=b'%PDF-1.4\n'
    offsets=[]
    for i,body in enumerate([b'/Type /Catalog /Pages 2 0 R', b'/Type /Pages /Kids [3 0 R] /Count 1',
       b'/Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 4 0 R',
       b'/Length %d >>\nstream\n'%len(content)+content+b'\nendstream'],1):
        offsets.append(len(out))
        out+=b'%d 0 obj\n<< '%i+body+(b' >>' if i!=4 else b'')+b'\nendobj\n'
    x=len(out)
    return out+b'xref\n0 5\n0000000000 65535 f \n'+b''.join(b'%010d 00000 n \n'%p for p in offsets)+b'trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n%d\n%%%%EOF\n'%x

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    files=[root/'Design.pdf',root/'Film.webm',root/'Sound.wav']
    files.extend([root/'Animation.gif',root/'Movie.mp4'])
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc=s=384x216:r=10:d=2',str(files[3])],check=True)
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc=s=384x216:r=10:d=3','-f','lavfi','-i','anullsrc=d=3','-pix_fmt','yuv420p','-c:v','libx264','-c:a','aac',str(files[4])],check=True)
    files[0].write_bytes(pdf())
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=c=green:s=320x180:d=1','-c:v','libvpx',str(files[1])],check=True)
    with wave.open(str(files[2]),'wb') as wav:
        wav.setparams((1,2,8000,0,'NONE','NONE'))
        wav.writeframes(bytes(16000))
    with browser(root/'profile') as js:
        print(run(js,"const paths="+json.dumps(list(map(str,files)))+""";
          const group=await m.files.add(await Promise.all(paths.map(p=>window.File.createFromFileName(p))));
          return Promise.all(group.slice(0,2).map(n=>m.files.preview(n.asset)))"""))
        for f in files: f.unlink()
        time.sleep(.8)
        colors=js("""return [...document.querySelectorAll('.canvas-file')].map(node=>{
          const img=node.querySelector('img');
          if(!img) return node.querySelector('audio')?.src?.slice(0,5);
          const c=document.createElement('canvas');c.width=c.height=1;
          const ctx=c.getContext('2d');
          if(img.naturalWidth)ctx.drawImage(img,0,0,1,1);
          return [img.naturalWidth,[...ctx.getImageData(0,0,1,1).data]];
        })""")
        print(colors)
        for width,visible in [(400,False),(1800,True)]:
            js(f"""const n=m.noteBoxes()[4];window.origMedia??=[n.w,n.h];
                n.w={width};n.h=Math.round(n.w/n.asset.ratio)+44;
                m.restoreCamera({{x:n.x-50,y:n.y-50,zoom:.1}});m.redrawBoard()""")
            time.sleep(.35)
            assert js("return !!document.querySelectorAll('.canvas-file')[4].querySelector('.file-play').getClientRects().length")==visible
        js("const n=m.noteBoxes()[4];[n.w,n.h]=window.origMedia;m.redrawBoard()")
        print("PASS play target follows card size at fixed zoom")
        for zoom in [.25,.5,1]:
            js(f"""const n=m.noteBoxes()[4];m.restoreCamera({{x:n.x-50,y:n.y-50,zoom:{zoom}}})""")
            time.sleep(.3)
            assert js("""const file=document.querySelectorAll('.canvas-file')[4],head=file.querySelector('header');
              const r=head.getBoundingClientRect(),body=file.querySelector('.file-content').getBoundingClientRect();
              const size=parseFloat(getComputedStyle(head.querySelector('strong')).fontSize)*m.camera().zoom;
              return Math.abs(r.bottom-body.top)<1 && Math.abs(r.left-file.getBoundingClientRect().left)<1 &&
                size>=Math.min(11,r.height*.5) && getComputedStyle(head).borderTopLeftRadius===getComputedStyle(file).borderTopLeftRadius"""),zoom
        js("m.files.commands(m.noteBoxes()[1]).find(([label])=>label==='Hide frame')[1]()")
        wait(js,"!!document.querySelector('.canvas-file[data-kind=video][data-plain]')")
        assert colors[0][1][0]>200 and colors[0][1][1]<50 and colors[1][1][1]>100 and colors[2]=='blob:'
        for i in [0,1,2]:
            js("m.files.open(m.noteBoxes()["+str(i)+"])")
            time.sleep(.8)
            info=js("""const el=document.querySelector('.file-dialog section')?.firstElementChild;
             return [el?.localName,el?.currentURI?.scheme,el?.duration,el?.error?.message]""")
            print(info)
            assert info[0]==['browser','video','audio'][i] and (info[1]=='file' if not i else info[2]==1)
            js("document.querySelector('.file-dialog').close()")
        for idx in (3,4):
            js(f"m.jumpNote(m.noteBoxes()[{idx}])")
            time.sleep(.4)
            js(f"""const n=m.noteBoxes()[{idx}],deck=window.gBrowser.tabpanels;
                m.restoreCamera({{x:n.x+n.w/2-deck.clientWidth*10,y:n.y+n.h/2-deck.clientHeight*10,zoom:.05}})""")
            time.sleep(.4)
            assert js(f"return !document.querySelectorAll('.canvas-file')[{idx}].querySelector('.file-play').getClientRects().length")
            js(f"""const n=m.noteBoxes()[{idx}];m.restoreCamera({{x:n.x-30,y:n.y-30,zoom:1}})""")
            time.sleep(.4)
            assert js(f"return Math.abs(document.querySelectorAll('.canvas-file')[{idx}].querySelector('.file-play').getBoundingClientRect().width-32)<1")
            js(f"document.querySelectorAll('.canvas-file')[{idx}].querySelector('.file-play').click()")
            time.sleep(.7)
            js(f"""const n=m.noteBoxes()[{idx}],d=window.gBrowser.tabpanels;
                m.restoreCamera({{x:n.x+n.w/2-d.clientWidth*10,y:n.y+n.h/2-d.clientHeight*10,zoom:.05}})""")
            time.sleep(.4)
            assert js(f"""const f=document.querySelectorAll('.canvas-file')[{idx}];
              const r=f.querySelector('.file-player').getBoundingClientRect(),b=f.querySelector('.playback').getBoundingClientRect();
              return Math.abs(b.x+b.width/2-r.x-r.width/2)<1 && Math.abs(b.top-r.bottom)<1""")
            print(js("""return [[...document.querySelectorAll('.playback')].map(b=>[b.textContent,b.scrollWidth,b.clientWidth]),
                Services.console.getMessageArray().filter(x=>/files.js/.test(x.message)).slice(-2).map(x=>x.message.slice(0,180))]"""))
            if idx==3:
                assert js("""const b=document.querySelector('.canvas-file .playback button');
                  if(b?.textContent!=='Pause') return false;
                  b.click();
                  if(b.textContent!=='Play') return false;
                  b.nextElementSibling.click();return b.textContent==='Pause'""")
            else:
                def move(x,y):
                    js.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},
                            actions=[dict(type="pointerMove",x=round(x),y=round(y))])])
                move(*js("""const r=document.querySelector('.canvas-file video').getBoundingClientRect();
                  return [r.x+r.width/2,r.y+r.height/2]"""))
                wait(js,"window.getComputedStyle(document.querySelector('.canvas-file video + .playback')).opacity==='1'")
                move(20,25)
                wait(js,"window.getComputedStyle(document.querySelector('.canvas-file video + .playback')).opacity==='0'")
                print('Hover and fade OK')
                assert js("""const v=document.querySelector('.canvas-file video');
                  if(!v || !v.currentTime) return false;
                  const bar=v.nextElementSibling;
                  bar.querySelector('[aria-pressed]').click();
                  bar.querySelectorAll('button')[1].click();
                  if(!v.muted) return false;
                  const [seek,volume]=bar.querySelectorAll('input');
                  volume.value=.3;volume.dispatchEvent(new window.Event('input'));
                  v.pause();seek.value=1.5;seek.dispatchEvent(new window.Event('input'));
                  return v.paused && v.loop && !v.muted && v.volume===.3 && v.currentTime===1.5 && bar.scrollWidth<=bar.clientWidth""")
        for zoom,width in ((.14,1200),(.14,2450),(1,500)):
            js(f"""const n=m.noteBoxes()[4],d=window.gBrowser.tabpanels;
              n.w={width};n.h=Math.round(n.w/n.asset.ratio)+44;
              m.restoreCamera({{zoom:{zoom},x:n.x+(n.w-d.clientWidth/{zoom})/2,y:n.y+(n.h-d.clientHeight/{zoom})/2}})""")
            time.sleep(.4)
            print(js("""const v=document.querySelector('.canvas-file video');
              return [m.camera(),v.getBoundingClientRect().toJSON(),v.nextElementSibling.getBoundingClientRect().toJSON(),v.closest('article').dataset.controls]"""))
            assert js("""const v=document.querySelector('.canvas-file video');
              const r=v.getBoundingClientRect(),b=v.nextElementSibling.getBoundingClientRect();
              return Math.abs(r.x+r.width/2-b.x-b.width/2)<1 &&
                (r.width<b.width?Math.abs(b.top-r.bottom)<1:b.top>=r.top && b.bottom<r.bottom)""")
        js("const v=document.querySelector('.canvas-file video');v.loop=true;v.play()")
        wait(js,"!document.querySelector('.canvas-file video').paused")
        js("""window.playQA=document.querySelector('.canvas-file video');
            window.toggleQA=playQA.closest('article').querySelector('.file-frame-toggle');
            toggleQA.click()""")
        wait(js,"toggleQA.title==='Show frame'&&playQA.closest('article')?.hasAttribute('data-plain')")
        js("toggleQA.click()")
        wait(js,"toggleQA.title==='Hide frame'&&!playQA.closest('article').hasAttribute('data-plain')")
        assert js("return playQA.isConnected&&!playQA.paused")
        print("PASS frame toggle keeps live playback")
        js("m.openOverview()")
        wait(js,"!!document.querySelector('#fly') && document.querySelector('.canvas-file video').paused")
        assert js("return document.querySelector('.canvas-file img.file-player + .playback button').textContent==='Play'")
        js("m.closeOverview()")
        print("5%, 14% and 100% positions and Flows pause OK")
        js("m.files.commands(m.noteBoxes()[4]).at(-1)[1]();m.library.open('Trash')")
        wait(js,"m.noteBoxes().length===4 && !!document.querySelector('.trash-restore')")
        js("document.querySelector('.trash-restore').click()")
        wait(js,"m.noteBoxes().length===5")
        js("m.files.open(m.noteBoxes()[4])")
        wait(js,"document.querySelector('.file-dialog video')?.duration===3")
        assert js("return document.querySelectorAll('.file-dialog .playback input').length===2")
        print('GIF, MP4, seek, mute, volume, loop and restore without original OK')
