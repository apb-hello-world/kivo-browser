"""Test the packaged helper without synthesizing keystrokes in other apps."""
import ctypes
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
        wait(js,"statusKey() && !statusKey().startsWith('Starting')")
        print(js("""return [statusKey(),Services.console.getMessageArray().filter(x=>/Float|Subprocess/.test(x.message)).slice(-4).map(x=>x.message.slice(0,260))]"""))
        assert js("return statusKey().startsWith('Available')")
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
