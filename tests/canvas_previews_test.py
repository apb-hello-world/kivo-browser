"""Camera thresholds and rendered label sizes in an isolated browser window."""
import base64, os, tempfile, time
from pathlib import Path
from storage_test import browser, demo, wait

demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as root:
  with browser(Path(root)/"profile") as js:
    time.sleep(.7)
    js("""window.q=s=>document.querySelector(s);
      for(let i=0;i<3;i++){m.newNote();q('#note-editor').close()}""")
    wait(js,"m.noteBoxes().length===3")
    js("""const pages=m.board();m.freezeLayout(pages);
      for(const [i,b] of pages.entries()){
        m.sizeCard(b.t,1300,1200);m.placeResizedCard({...b,x:i*1400,y:1200});
      }
      const pic=document.createElement("canvas");pic.width=600;pic.height=260;
      const ctx=pic.getContext("2d");ctx.fillStyle="#356472";ctx.fillRect(0,0,600,260);
      ctx.fillStyle="white";ctx.font="bold 30px system-ui";ctx.fillText("Wide snapshot",190,50);
      m.recentPreview=()=>pic;
      for(const [i,n] of m.noteBoxes().entries())Object.assign(n,{
        x:1400*i,y:0,w:[580,710,1180][i],h:[960,960,1010][i],
        title:["Kivo roadmap remaining work","Changes / Bugs / Updates","Crafting list"][i],
        body:"Read the guide and check the supplies."});
      m.canvasItems.change();m.save()""")
    for z in (.08,.10,.12,.14,.17,.19,.20,.25,.34):
        js(f"m.restoreCamera({{x:-120,y:-130,zoom:{z}}})")
        wait(js,f"m.camera().zoom==={z}&&q('.map-tile')&&q('.canvas-note')")
        time.sleep(.24)
        assert js("return document.querySelectorAll('.canvas-note[data-excerpt]').length")== (3 if z>=.20 else 0),z
        if z<.20:
            heights=js("return [...document.querySelectorAll('.canvas-note .note-icon')].map(i=>i.getBoundingClientRect().height)")
            assert len(heights)==3 and min(heights)>14 and max(heights)<20,(z,heights)
        assert js("""return !q('.map-tile canvas')&&q('.map-tile img').offsetWidth>0&&
          q('.map-tile strong').offsetHeight>0"""),z
        if os.environ.get('KIVO_GROUP_SHOTS'):
            (demo.ROOT/f"dist/groups-preview{int(100*z)}.png").write_bytes(base64.b64decode(js.call("WebDriver:TakeScreenshot",full=False)["value"]))
    js("m.restoreCamera({x:-120,y:-130,zoom:.35})")
    wait(js,"m.camera().zoom===.35&&!q('.map-tile')&&q('.live-card')")
    for z in (.35, .36, .47, .48, .49):
        js(f"m.restoreCamera({{x:-120,y:-130,zoom:{z}}})")
        wait(js, f"m.camera().zoom==={z} && q('.live-card') && !q('.map-tile')")
        wait(js, "q('.note-markdown').inert===" + ("true" if z < .48 else "false"))
        assert js("""const body=q('.note-markdown');
          const wheel=altKey=>body.dispatchEvent(new WheelEvent("wheel",{
            deltaMode:1,deltaY:1,altKey,bubbles:true,cancelable:true
          }));
          return [wheel(false),wheel(true)]""") == [z >= .48, False], z
    print("PASS three note sizes, native note scroll, modifier zoom and live web transition")
