"""A single Codex transport across permission changes and real Kivo restarts."""
import json, os, queue, shutil, subprocess, tempfile, threading
from pathlib import Path
from storage_test import demo, wait, run
from mcp_test import mcp_profile

def plugin_test(root, env):
    env = dict(env, CODEX_HOME=str(root / "isolated-codex"))
    Path(env["CODEX_HOME"]).mkdir()
    for args in [["marketplace","add",str(demo.ROOT/"codex-marketplace")],["add","kivo@kivo-browser"]]:
        subprocess.run(["codex","plugin",*args,"--json"],check=True,env=env,cwd=root,stdout=subprocess.DEVNULL)
    with subprocess.Popen(["codex","app-server"],env=env,cwd=root,stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE,encoding="utf8") as server:
        timer=threading.Timer(30,server.kill)
        timer.start()
        try:
            def rpc(i,method,params):
                req=dict(jsonrpc="2.0",method=method,params=params)
                if i: req["id"]=i
                server.stdin.write(json.dumps(req)+"\n")
                server.stdin.flush()
                if i:
                    for line in server.stdout:
                        msg=json.loads(line)
                        if msg.get("id")==i:
                            assert "result" in msg,msg.get("error")
                            return msg["result"]
                    raise RuntimeError("Codex test server stopped")
            rpc(1,"initialize",dict(clientInfo=dict(name="kivo_test",version="1"),capabilities=dict(experimentalApi=True)))
            rpc(None,"initialized",{})
            status=rpc(2,"mcpServerStatus/list",{})
            print("Codex MCP discovery",[(s["name"],len(s["tools"])) for s in status["data"]])
            assert any("list_flows" in s["tools"] for s in status["data"])
        finally:
            timer.cancel()
            server.terminate()

def test(root):
    demo.SITES = ["https://example.invalid/test"]
    profile = root / "profile"
    local = root / "Kivo/Codex"
    local.mkdir(parents=True)
    bridge = root / "Kivo/runtime/KivoMCP.exe"
    bridge.parent.mkdir()
    shutil.copyfile(demo.EXE.parent / "KivoMCP.exe", bridge)
    env = dict(os.environ, LOCALAPPDATA=str(root))
    env.pop("PSMODULEPATH",None)
    plugin = demo.ROOT / "codex-marketplace/plugins/kivo"
    args = json.loads((plugin / "mcp.json").read_text())["mcpServers"]["kivo"]
    cmd = [args["command"]] + [x.replace("${PLUGIN_ROOT}", str(plugin)) for x in args["args"]]
    changes = []
    replies = queue.Queue()

    def send(i, method, **params):
        proc.stdin.write(json.dumps(dict(jsonrpc="2.0", id=i, method=method, params=params))+"\n")
        proc.stdin.flush()

    def receive(i):
        while True:
            line = replies.get(timeout=15)
            assert line, proc.poll()
            obj = json.loads(line)
            if obj.get("method") == "notifications/tools/list_changed":
                changes.append(i)
                continue
            assert obj["id"] == i, obj
            return obj

    def reader():
        for line in proc.stdout:
            replies.put(line)
        replies.put(None)

    def names(i):
        send(i, "tools/list")
        return {t["name"] for t in receive(i)["result"]["tools"]}

    key = "cardbrowser.mcp.connections.v1"
    with mcp_profile(profile, keep=True) as js:
        js("""m.closeOverview();window.q=s=>document.querySelector(s);
            q('#card-settings').click();q('[aria-controls=settings-mcp]').click();q('#mcp-create').click();
            const d=q('#mcp-config'),role=d.querySelectorAll('select')[1];
            role.value='Developer';role.onchange();
            [...d.querySelectorAll('input')].find(x=>x.value===m.flows[0].id).checked=true;
            d.querySelector('.mc-primary').click()""")
        wait(js,"q('#settings-mcp .mc-panel small')?.textContent==='Ready'")
        token = run(js, f"""const g=JSON.parse(Services.prefs.getStringPref('{key}'))[0];
            const b=await Components.classes["@mozilla.org/security/oskeystore;1"].getService(Components.interfaces.nsIOSKeyStore).asyncDecryptBytes("Kivo MCP "+g.id,g.wrapped);
            return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')""")
        subprocess.run(["powershell.exe","-NoProfile","-NonInteractive","-Command",
            "$s=ConvertTo-SecureString ([Console]::ReadLine()) -AsPlainText -Force; "
            "[IO.File]::WriteAllText(($env:LOCALAPPDATA+'\\Kivo\\Codex\\connection.dpapi'),(ConvertFrom-SecureString $s))"],
            input=token+"\n",text=True,env=env,check=True)
        if os.getenv("KIVO_TEST_CODEX"):
            plugin_test(root,env)
            wait(js,"q('#settings-mcp .mc-panel small')?.textContent==='Ready'")
        proc = subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,encoding="utf8",
                                env=dict(env, ProgramFiles=str(root)))
        threading.Thread(target=reader,daemon=True).start()
        send(1,"initialize",protocolVersion="2025-11-25",capabilities={})
        assert receive(1)["result"]["capabilities"]["tools"]["listChanged"]
        assert "read_note" in names(2)
        send(3,"tools/call",name="list_flows",arguments={})
        flow=json.loads(receive(3)["result"]["content"][0]["text"])[0]["id"]
        send(4,"tools/call",name="open_card",arguments=dict(flowId=flow,url="https://example.invalid/new"))
        wait(js,"q('#mcp-request')")
        js(f"""const g=JSON.parse(Services.prefs.getStringPref('{key}'));
            g[0].permissions.read='deny';Services.prefs.setStringPref('{key}',JSON.stringify(g))""")
        assert "error" in receive(4)
        wait(js,"q('#settings-mcp .mc-panel small')?.textContent==='Ready'")
        assert "read_note" not in names(5)
        assert not js("return !!q('#mcp-request')")
    with mcp_profile(profile, restart=True) as js:
        assert "read_note" not in names(6)
        send(7,"tools/call",name="list_flows",arguments={})
        assert json.loads(receive(7)["result"]["content"][0]["text"])[0]["id"]==flow
        assert changes==[5,6],changes
        js("""document.getElementById('card-settings').click();
            document.querySelector('[aria-controls=settings-mcp]').click();
            const cmd=t=>[...document.querySelectorAll('#settings-mcp .mc-buttons button')].find(b=>b.textContent===t).click();
            cmd("Revoke");cmd("Confirm revoke");""")
        wait(js,"!document.querySelector('#settings-mcp .mc-panel')")
        send(8,"tools/list")
        assert "error" in receive(8)
    proc.stdin.close()
    assert proc.wait(timeout=5)==0
    print("PASS cancelled pending action, permission refresh, browser restart, scope, revoke")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
        test(Path(tmp))
