"""Test the packaged helper without synthesizing keystrokes in other apps."""
import ctypes
import base64
import subprocess
import sys
import tempfile
from pathlib import Path
from first_launch_test import select_runtime
from storage_test import demo, browser, wait

root=Path(sys.argv[1]).resolve()
select_runtime(root)
demo.PREFS+='user_pref("cardbrowser.float.test",true);\nuser_pref("cardbrowser.firstFlight.v1",true);\n'
demo.SITES=[]
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)/"profile") as js:
        js("""window.statusKey=()=>{m.refreshFloat();return document.getElementById('float-status').textContent};
               window.switchKey=v=>Services.prefs.setBoolPref('cardbrowser.float.global',v)""")
        wait(js,"statusKey().startsWith('Available') || statusKey().includes('in use')")
        print(js("""return [statusKey(),Services.console.getMessageArray().filter(x=>/Float|Subprocess/.test(x.message)).slice(-4).map(x=>x.message.slice(0,260))]"""))
        assert js("return statusKey().startsWith('Available')")
        js("""m.closeOverview();window.q=s=>document.querySelector(s);
          q('#card-settings').click();
          q('[aria-controls=settings-shortcuts]').click();
          window.bind=q('[data-binding=float]');
          window.recordKey=(key,mods)=>window.dispatchEvent(new KeyboardEvent('keydown',
              {key,...mods,bubbles:true,cancelable:true}));
          bind.click();recordKey('k',{ctrlKey:true})""")
        assert js("return bind.hasAttribute('data-listening') && q('.key-status').textContent.includes('Already assigned')")
        js("recordKey('Escape',{});bind.click();recordKey('k',{altKey:true,shiftKey:true})")
        assert js("return bind.textContent==='Alt+Shift+K' && q('#kivo-float').title.includes('Alt+Shift+K')")
        wait(js,"statusKey().startsWith('Available')")
        user=ctypes.windll.user32
        assert user.RegisterHotKey(None,55,3,0x4b)
        user.UnregisterHotKey(None,55)
        assert not user.RegisterHotKey(None,55,5,0x4b)
        (demo.ROOT/"dist/float-key.png").write_bytes(base64.b64decode(
            js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        js("bind.nextSibling.click()")
        wait(js,"bind.textContent==='Ctrl+Alt+K' && statusKey().startsWith('Available')")
        assert user.RegisterHotKey(None,55,5,0x4b)
        user.UnregisterHotKey(None,55)
        js("q('#card-options').hidePopover()")
        print("PASS record, reject duplicate, Escape, release old chord, register new chord and reset")
        # Only send the registered hotkey notification to this fixture's own helper.
        pid=int(js("return Services.appinfo.processID"))
        command=f"""$helper=Get-CimInstance Win32_Process -Filter "ParentProcessId={pid} AND Name='Kivo.exe'" | Where-Object {{ $_.CommandLine -match '--float-shortcut' }}
if (@($helper).Count -ne 1) {{throw "No unique shortcut helper"}}
((Get-Process -Id $helper.ProcessId).Threads | Sort-Object StartTime | Select-Object -First 1).Id"""
        tid=int(subprocess.check_output(["powershell.exe","-NoProfile","-Command",command],creationflags=subprocess.CREATE_NO_WINDOW))
        assert ctypes.windll.user32.PostThreadMessageW(tid,0x312,1,0x4b0003)
        wait(js,"m.floatWindow?.document.getElementById('float-keep')")
        js("m.floatWindow.close()")
        with browser(Path(tmp)/"second") as second:
            wait(second,"document.getElementById('float-status').textContent.includes('in use')")
            js("switchKey(false)")
            wait(js,"statusKey().startsWith('Shortcut off')")
            second("Services.prefs.setBoolPref('cardbrowser.float.global',false)")
            second("Services.prefs.setBoolPref('cardbrowser.float.global',true)")
            wait(second,"document.getElementById('float-status').textContent.startsWith('Available')")
        print("PASS Windows hotkey notification, ownership conflict, disable and handoff")
        js("Services.prefs.setStringPref('cardbrowser.float.binding','Alt+Shift+K');switchKey(true)")
        wait(js,"statusKey().startsWith('Available')")
    with browser(Path(tmp)/"profile") as reopened:
        wait(reopened,"document.getElementById('float-status').textContent.startsWith('Available')")
        assert reopened("return document.getElementById('kivo-float').title.includes('Alt+Shift+K')")
        assert not user.RegisterHotKey(None,55,5,0x4b)
        print("PASS custom binding survives restart")
