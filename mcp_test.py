"""End-to-end MCP test using only a disposable profile and synthetic data."""
import base64, json, os, queue, subprocess, tempfile, threading
from contextlib import contextmanager
from pathlib import Path
from storage_test import browser, demo, wait, run

if os.getenv("KIVO_TEST_STAGE"):
    demo.EXE = Path(os.environ["KIVO_TEST_STAGE"]) / "runtime/Kivo.exe"
    os.environ["XUL_APP_FILE"] = str(demo.EXE.parent / "browser/application.ini")


def launch(token):
    return subprocess.Popen([demo.EXE.parent / "KivoMCP.exe"],
        env=dict(os.environ, KIVO_MCP_TOKEN=token), stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        encoding="utf-8", creationflags=subprocess.CREATE_NO_WINDOW)


@contextmanager
def client(token):
    with launch(token) as p:
        try:
            yield p
        finally:
            if p.poll() is None:
                p.kill()


def exercise(js):
    js("""m.closeOverview();window.q=s=>document.querySelector(s);
      const work=m.make('Kivo Work');m.flows.splice(m.flows.length-1,0,work);m.save();
      window.orig=m.identity(gBrowser.selectedTab);
      q('#card-settings').click();q('[aria-controls=settings-mcp]').click();q('#mcp-create').click();
      const d=q('#mcp-config'),role=d.querySelectorAll('select')[1];
      role.value='Organizer';role.onchange();
      d.querySelectorAll('details select')[2].value='allow';
      [...d.querySelectorAll('input')].find(x=>x.value===work.id).click();
      d.querySelector('.mc-primary').click()""")
    ready="q('#settings-mcp .mc-panel small')?.textContent==='Ready'"
    try:
        wait(js, ready)
    except AssertionError:
        print(js("return [q('#mcp-config [role=alert]')?.textContent,q('#settings-mcp')?.textContent]"))
        raise
    assert js("""const stop=q('#settings-mcp .mc-stop');
        return !stop.hidden && stop.getBoundingClientRect().top-q('.mc-panel').getBoundingClientRect().bottom>=10""")
    token=run(js,"""const g=JSON.parse(Services.prefs.getStringPref("cardbrowser.mcp.connections.v1"))[0];
        const b=await Components.classes["@mozilla.org/security/oskeystore;1"].getService(Components.interfaces.nsIOSKeyStore).asyncDecryptBytes("Kivo MCP "+g.id,g.wrapped);
        return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')""")
    with launch(token[:16]+"0"*48) as bad:
        assert not bad.communicate("",timeout=8)[0] and bad.returncode
    with client(token) as p:
        out=queue.Queue()
        def reader():
            for line in p.stdout:
                out.put(json.loads(line))
            out.put(None)
        threading.Thread(target=reader,daemon=True).start()
        serial=0
        def rpc(method,params=None,button=None):
            nonlocal serial
            serial+=1
            req=dict(jsonrpc="2.0",method=method,params=params or {})
            if not method.startswith("notifications/"):
                req["id"]=serial
            p.stdin.write(json.dumps(req,ensure_ascii=False)+"\n")
            p.stdin.flush()
            if "id" not in req:
                return
            if button:
                wait(js,"q('#mcp-request')")
                js("q('#mcp-request "+button+"').click()")
            try:
                response=out.get(timeout=6)
            except queue.Empty:
                print(js("return q('#settings-mcp').textContent"))
                raise
            assert response and response["id"]==serial and "result" in response,response
            return response["result"]
        def call(name,/,deny=False,button=None,**args):
            result=rpc("tools/call",dict(name=name,arguments=args),button)
            assert result.get("isError",False)==deny,(name,result)
            if not deny:
                return json.loads(result["content"][0]["text"])
        rpc("initialize",dict(protocolVersion="2025-11-25",capabilities={},clientInfo=dict(name="test",version="1")))
        rpc("notifications/initialized")
        print("Tools",len(rpc("tools/list")["tools"]))
        flows=call("list_flows")
        assert [f["name"] for f in flows]==["Kivo Work"],flows
        flow=flows[0]["id"]
        call("list_cards",True,flowId=js("return m.flows[0].id"))
        call("update_card",True,id=js("return orig"),pinned=True)
        call("open_card",True,flowId=flow,url="file:///C:/")
        card=call("open_card",flowId=flow,url="https://example.invalid/agent")
        assert js("return orig===m.identity(gBrowser.selectedTab)")
        assert call("list_cards")[0]["id"]==card["id"]
        call("update_card",id=card["id"],pinned=True)
        assert call("list_cards")[0]["pinned"]
        call("update_card",id=card["id"],pinned=False)
        note=call("create_note",flowId=flow,title="Plan",body="Test 🎉")
        assert call("read_note",id=note["id"])["body"]=="Test 🎉"
        call("update_note",button=".mc-primary",id=note["id"],append=" updated")
        assert call("read_note",id=note["id"])["body"].endswith(" updated")
        data=base64.b64encode(b"test").decode()
        file=call("attach_file",flowId=flow,name="test.txt",base64=data)
        call("connect_items",**{"from":note["id"],"to":card["id"]})
        call("link_attachment",**{"from":file["id"],"to":card["id"]})
        call("arrange_canvas",placements=[dict(id=note["id"],x=55,y=42)])
        canvas=call("get_canvas")
        assert len(canvas["edges"])>=2 and any(b["x"]==55 for b in canvas["items"]),canvas
        call("read_file",True,"button:not(.mc-primary)",id=file["id"])
        assert call("read_file",button=".mc-primary",id=file["id"])["base64"]==data
        js("q('#mcp-indicator').click()")
        p.wait(timeout=6)
    js("window.cmd=t=>[...document.querySelectorAll('.mc-buttons button')].find(x=>x.textContent===t).click();cmd('Resume')")
    wait(js,ready)
    js("""cmd('Edit');const d=q('#mcp-config'),role=d.querySelectorAll('select')[1];
      role.value='Viewer';role.onchange();d.querySelector('.mc-primary').click()""")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        threading.Thread(target=reader,daemon=True).start()
        rpc("initialize",dict(protocolVersion="2025-11-25"))
        rpc("notifications/initialized")
        assert "read_note" not in [t["name"] for t in rpc("tools/list")["tools"]]
        call("read_note",True,id=note["id"])
        call("create_note",True,title="Denied",flowId=flow)
        assert len(call("list_notes"))==1
    js("cmd('Revoke');cmd('Confirm revoke')")
    wait(js,"!q('.mc-panel')")
    assert js("""const s=q('#settings-mcp .sync-activity summary');s.click();
        return s.parentNode.open && Number(s.querySelector('span').textContent)>0 &&
            getComputedStyle(s,'::before').maskImage.includes('kivo-chevron') && q('.mc-stop').hidden""")
    print("PASS scoped MCP, background card, note, file, links, layout, approvals, pause, resume and revoke")


if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
        with browser(Path(tmp)/"mcp") as js:
            exercise(js)
