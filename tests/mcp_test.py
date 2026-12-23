"""End-to-end MCP test using only a disposable profile and synthetic data."""
import base64, json, os, queue, subprocess, tempfile, threading
from contextlib import contextmanager
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from storage_test import browser, demo, wait, run


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/redirect":
            self.send_response(302)
            self.send_header("Location", f"http://localhost:{self.server.server_port}/outside")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.end_headers()
        self.wfile.write(b"""<!doctype html><title>Background test</title><script>console.log("fixture")</script>
          <h1>Preview fixture</h1><button onclick="this.textContent='Clicked'">Run</button>
          <a href="/safe?token=hidden">Docs</a><div style="height:4000px">Tall</div>""")
        if self.path == "/form":
            self.wfile.write(b"""<input placeholder="Search" oninput="document.title=this.value"><input type=password value="hidden">
              <select><option>First</option><option>Second</option></select>
              <div id="excerpt">before start <span hidden>hidden draft</span><span contenteditable>editable draft</span><span>middle</span> end after</div>
              <script>
                const excerpt = document.querySelector("#excerpt");
                getSelection().setBaseAndExtent(excerpt.firstChild,7,excerpt.lastChild,4);
              </script>""")

demo.use_staged_runtime()

@contextmanager
def mcp_profile(profile, *, restart=False, keep=False):
    """Only the reconnect fixture carries a test grant across restarts."""
    if not __debug__ or profile.exists()!=restart:
        raise RuntimeError("Expected a disposable MCP profile")
    with browser(profile) as js:
        assert Path(js("return PathUtils.profileDir")).samefile(profile)
        cleanup = True
        try:
            yield js
            cleanup = not keep
        finally:
            if cleanup:
                run(js,"""const key="cardbrowser.mcp.connections.v1";
                  const grants=JSON.parse(Services.prefs.getStringPref(key,"[]"));
                  const store=Components.classes["@mozilla.org/security/oskeystore;1"].getService(Components.interfaces.nsIOSKeyStore);
                  Services.prefs.clearUserPref(key);
                  for(const {id} of grants){
                    const label="Kivo MCP "+id;
                    if(await store.asyncSecretAvailable(label))await store.asyncDeleteSecret(label);
                  }""")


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


def exercise(js,site):
    js("""m.closeOverview();window.q=s=>document.querySelector(s);
      const work=m.make('Kivo Work');m.flows.splice(m.flows.length-1,0,work);m.save();
      window.orig=m.identity(gBrowser.selectedTab);
      q('#card-settings').click();q('[aria-controls=settings-mcp]').click();q('#mcp-create').click();
      const d=q('#mcp-config'),role=d.querySelectorAll('select')[1];
      if(role.value!=='Viewer'||d.querySelectorAll('details select')[0].value!=='allow')
        throw Error("Unexpected default grant");
      role.value='Developer';role.onchange();
      if(q('#mc-site-mode').value!=='ask')throw Error("Unexpected website default");
      q('#mc-site-mode').value='approved';
      d.querySelector("textarea").value='SITE';
      d.querySelectorAll('details select')[2].value='allow';
      [...d.querySelectorAll('input')].find(x=>x.value===work.id).click();
      d.querySelector('.mc-primary').click()""".replace('SITE',site))
    ready="q('#settings-mcp .mc-panel small')?.textContent==='Ready'"
    try:
        wait(js, ready)
    except AssertionError:
        print(js("return [q('#mcp-config [role=alert]')?.textContent,q('#settings-mcp')?.textContent]"))
        raise
    assert js("""const stop=q('#settings-mcp .mc-stop');
        return !stop.hidden && stop.getBoundingClientRect().top-q('.mc-panel').getBoundingClientRect().bottom>=10""")
    token=run(js,"""const g=JSON.parse(Services.prefs.getStringPref("cardbrowser.mcp.connections.v1"))[0];
        window.testKeyLabel="Kivo MCP "+g.id;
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
                assert js("return q('#mcp-request').matches(':popover-open') && q('#mcp-request').getBoundingClientRect().height>0")
                if params.get("name")=="fill_field":
                    # Exercise the actual keyboard path while an approval is pending.
                    js.call("Marionette:SetContext",value="content")
                    try:
                        js.call("WebDriver:PerformActions",actions=[dict(type="key",id="typing",actions=[
                            dict(type="keyDown",value="x"),dict(type="keyUp",value="x")])])
                    finally:
                        js.call("Marionette:SetContext",value="chrome")
                if button=="block-site":
                    js("Services.prefs.setStringPref(m.mcpSites.globalKey,JSON.stringify(['localhost']))")
                else:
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
        names=[t['name'] for t in rpc("tools/list")["tools"]]
        assert not set(names).intersection({"focus_card","close_card","switch_flow","show_canvas"})
        print("Tools",len(names))
        flows=call("list_flows")
        assert [f["name"] for f in flows]==["Kivo Work"],flows
        flow=flows[0]["id"]
        call("list_cards",True,flowId=js("return m.flows[0].id"))
        call("update_card",True,id=js("return orig"),pinned=True)
        call("open_card",True,flowId=flow,url="file:///C:/")
        card=call("open_card",flowId=flow,url=site+"/")
        cid=card["id"]
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0]?.label==='Background test'")
        js("""const input=q('#settings-search');input.focus();input.value='still typing';input.setSelectionRange(3,3);
            window.kept=()=>document.activeElement===input&&input.selectionStart===3&&input.value==='still typing'""")
        assert js("return kept()")
        assert "Preview fixture" in call("read_page",id=cid)["text"]
        assert call("find_on_page",id=cid,text="Tall")["found"]
        assert call("get_links",id=cid)[0]["link"]==site+"/safe"
        ref=call("inspect_page",id=cid)[0]["ref"]
        assert call("get_element_bounds",id=cid,ref=ref)["bounds"]["width"]>0
        assert "padding" in call("get_computed_styles",id=cid,ref=ref)
        assert "resources" in call("get_performance",id=cid)
        assert isinstance(call("get_network_requests",id=cid),list)
        assert call("wait_for_element",id=cid,label="Run")["found"]
        assert any(e['level']=='log' for e in call("get_console_logs",id=cid))
        assert isinstance(call("get_page_errors",id=cid),list)
        assert call("scroll_page",id=cid,delta=200)["scrollY"]>0
        call("scroll_page",id=cid,delta=-200)
        call("click_element",True,"button:not(.mc-primary)",id=cid,ref=ref)
        call("press_key",button=".mc-primary",id=cid,ref=ref,key="ArrowDown")
        call("click_element",button=".mc-primary",id=cid,ref=ref)
        assert "Clicked" in call("read_page",id=cid)["text"]
        image=rpc("tools/call",dict(name="screenshot_card",arguments=dict(id=cid)),".mc-primary")
        assert image["content"][0]["type"]=="image",str(image)[:150]
        crop=rpc("tools/call",dict(name="screenshot_element",arguments=dict(id=cid,ref=ref)),".mc-primary")
        assert crop["content"][0]["type"]=="image",str(crop)[:150]
        assert js("return kept()")
        viewport=call("set_viewport",button=".mc-primary",id=cid,width=780,height=540)
        print("Measured viewport",viewport["width"],viewport["height"])
        assert viewport["matched"],viewport
        assert js("return kept()")
        js("q('#card-options').hidePopover();gBrowser.selectedBrowser.focus()")
        def foreground(script):
            js.call("Marionette:SetContext",value="content")
            try:
                return js.call("WebDriver:ExecuteScript",script=script,args=[])["value"]
            finally:
                js.call("Marionette:SetContext",value="chrome")
        foreground("""const t=document.createElement("input");t.id="typing";
            document.body.prepend(t);t.focus();t.value="foreground";t.setSelectionRange(4,4)""")
        call("scroll_page",id=cid,delta=50)
        assert call("set_viewport",button=".mc-primary",id=cid,width=390,height=720)["matched"]
        call("navigate_card",True,id=cid,url="https://example.invalid")
        call("navigate_card",button=".mc-primary",id=cid,url=site+"/form")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/form'")
        controls=call("inspect_page",id=cid)
        assert call("read_selection",id=cid)["text"]=="start middle end"
        assert "draft" not in call("read_page",id=cid)["text"]
        print("PASS selected text respects visible text boundaries and excludes editable content")
        call("screenshot_card",True,".mc-primary",id=cid)
        call("click_element",True,id=cid,ref=ref)
        assert len([e for e in controls if e['tag']=='input'])==1,controls
        call("fill_field",button=".mc-primary",id=cid,ref=next(e["ref"] for e in controls if e["tag"]=="input"),text="test")
        assert call("get_page_info",id=cid)["title"]=="test"
        call("select_option",button=".mc-primary",id=cid,ref=next(e["ref"] for e in controls if e["tag"]=="select"),index=1)
        call("go_back",button=".mc-primary",id=cid)
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/'")
        call("go_forward",button=".mc-primary",id=cid)
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/form'")
        call("navigate_card",button=".mc-primary",id=cid,url=site+"/redirect")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.host==='localhost'")
        call("read_page",True,id=cid)
        assert foreground("""const t=document.getElementById('typing');
          return document.activeElement===t&&t.value==='forexground'&&t.selectionStart===5""")
        print("PASS background inspection, diagnostics, scroll, click, screenshot, form, focus, redirect isolation")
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
        js("q('#mcp-indicator').click();q('#mcp-activity .mc-stop').click()")
        p.wait(timeout=6)
    js("q('#card-settings').click();q('[aria-controls=settings-mcp]').click();window.cmd=t=>[...document.querySelectorAll('.mc-buttons button')].find(x=>x.textContent===t).click();cmd('Resume')")
    wait(js,ready)
    assert run(js,"""const p=m.mcpSites;
        const g={mode:'all',sites:[],blocked:p.parse('*.bank.example bank.example')};
        const ask=s=>p.decision(g,new URL(s),new Set());
        for(const bad of ['*','*.com','https://user:pass@site.example','https://site.example/path']){
          try {p.parse(bad);return false;}catch{}
        }
        const sub={blocked:p.parse('*.bank.example')};
        if(p.blocked(sub,new URL('https://bank.example'))||
           !p.blocked(sub,new URL('https://a.b.bank.example')))return false;
        if(await ask('http://100.64.0.1')!=='ask'||await ask('http://[fe80::1]')!=='ask'||
           await ask('http://[::ffff:7f00:1]')!=='ask')return false;
        return p.mode({})==='approved' && p.blocked(g,new URL('https://bank.example:8443')) &&
          p.blocked(g,new URL('http://pay.bank.example.'))&&!p.blocked(g,new URL('http://notbank.example')) &&
          await ask('http://127.0.0.1')==='ask' && await ask('http://192.168.0.1')==='ask' &&
          await ask('https://[::1]')==='ask' && await ask('https://1.1.1.1')==='allow' &&
          await p.decision({sites:p.parse('localhost')},new URL('http://localhost:4312'),new Set())==='allow'""")
    js("""cmd('Edit');q('#mc-site-mode').value='ask';
       q('#mcp-config textarea').value='';
       q('#mcp-config').querySelectorAll('details select')[2].value='ask';
       q('#mcp-config .mc-primary').click();
       window.flashes=0;const request=window.getAttention.bind(window);
       window.getAttention=()=>{window.flashes++;request()};""")
    wait(js,ready)
    def initialize():
        threading.Thread(target=reader,daemon=True).start()
        rpc("initialize",dict(protocolVersion="2025-11-25"))
        rpc("notifications/initialized")
    with client(token) as p:
        out=queue.Queue()
        initialize()
        call("read_page",True,"button:not(.mc-primary)",id=cid)
        assert call("read_page",button=".mc-primary",id=cid)["title"]=="Background test"
        call("read_page",button=".mc-session",id=cid)
        assert js("return !q('#mcp-request') && ![...document.querySelectorAll('.kl-notice')].some(x=>x.textContent.includes('needs permission'))")
        call("read_page",id=cid)
        assert js("return window.flashes")==3
        # Saving a global block in any window ends the session approval.
        js("Services.prefs.setStringPref(m.mcpSites.globalKey,JSON.stringify(['localhost']))")
        assert call("list_flows")[0]["cards"]==len(call("list_cards"))==0
        masked=call("get_canvas")
        assert all(item["id"]!=cid for item in masked["items"])
        assert all(cid not in (edge["from"],edge["to"]) for edge in masked["edges"])
        js("Services.prefs.clearUserPref(m.mcpSites.globalKey)")
        call("read_page",True,"block-site",id=cid)
        assert js("return !q('#mcp-request')")
        js("Services.prefs.clearUserPref(m.mcpSites.globalKey)")
        call("read_page",True,"button:not(.mc-primary)",id=cid)
        assert call("list_flows")[0]["cards"]==len(call("list_cards"))==1
        call("open_card",button=".mc-primary",flowId=flow,url=site.replace('127.0.0.1','localhost')+"/extra")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        initialize()
        # Shorten only the approval deadline in this disposable browser.
        js("""window.realTimer=window.setTimeout.bind(window);
           window.setTimeout=(fn,ms,...args)=>window.realTimer(fn,ms===45000?300:ms,...args)""")
        call("read_page",True,id=cid)
        assert js("return !q('#mcp-request') && !!q('.mc-expired') && !q('#mcp-indicator').hidden")
        js("Services.prefs.setStringPref(m.mcpSites.globalKey,JSON.stringify(['localhost']))")
        assert js("return !q('.mc-expired')")
        js("Services.prefs.clearUserPref(m.mcpSites.globalKey)")
        call("read_page",True,id=cid)
        js("q('.mc-expired button:last-child').click()")
        assert js("return !q('.mc-expired')")
        # Different local origins generate distinct notices. None are approved.
        for port in range(31000,31011):
            call("open_card",True,flowId=flow,url=f"http://localhost:{port}/")
        assert js("""const notices=[...document.querySelectorAll('.mc-expired')];
            const limited=notices.length===10 && !notices.some(n=>n.textContent.includes(':31000'))
              && notices.some(n=>n.textContent.includes(':31010'));
            for(const n of notices)n.querySelector('button:last-child').click();
            return limited;""")
        print("PASS expired website notices capped at ten per connection")
        call("read_page",True,id=cid)
        js("""window.setTimeout=window.realTimer;
           q('.mc-expired .kl-link').click();
           [...document.querySelectorAll('dialog.mc-dialog .mc-primary')].find(x=>x.textContent==='Allow future access').click()""")
        assert js("return !q('.mc-expired')")
        call("read_page",id=cid)
        js("""q('#mc-global-edit').click();q('#mc-global textarea').value='localhost';
           q('#mc-global .mc-primary').click()""")
        call("read_page",True,id=cid)
        assert not any(t["id"]==cid for t in call("list_cards"))
        js("""q('#mc-global-edit').click();q('#mc-global textarea').value='';
           q('#mc-global .mc-primary').click()""")
        call("read_page",id=cid)
        extra=call("open_card",button=".mc-primary",flowId=flow,url=site+"/extra")
        assert extra["flowId"]==flow
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs.some(t=>t.linkedBrowser.currentURI.spec==='SITE/extra')".replace("SITE",site))
        call("read_page",True,"button:not(.mc-primary)",id=extra["id"])
        call("open_card",True,".mc-danger",flowId=flow,url="http://127.0.0.1:5555/")
        call("open_card",True,flowId=flow,url="http://127.0.0.1:5555/")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        initialize()
        call("read_page",id=cid)
        call("open_card",True,flowId=flow,url="http://127.0.0.1:5555/")
    wait(js,ready)
    print("PASS taskbar attention, deny, once, session expiry, persistent site decisions, global precedence")
    js("""cmd('Edit');const d=q('#mcp-config'),role=d.querySelectorAll('select')[1];
      role.value='Viewer';role.onchange();d.querySelector('.mc-primary').click()""")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        threading.Thread(target=reader,daemon=True).start()
        rpc("initialize",dict(protocolVersion="2025-11-25"))
        rpc("notifications/initialized")
        assert "read_note" not in [t["name"] for t in rpc("tools/list")["tools"]]
        call("read_page",True,id=cid)
        call("read_note",True,id=note["id"])
        call("create_note",True,title="Denied",flowId=flow)
        assert len(call("list_notes"))==1
    js("cmd('Revoke');cmd('Confirm revoke')")
    wait(js,"!q('.mc-panel')")
    assert run(js,"""const store=Components.classes["@mozilla.org/security/oskeystore;1"].getService(Components.interfaces.nsIOSKeyStore);
        return !await store.asyncSecretAvailable(window.testKeyLabel);""")
    assert js("""const s=q('#settings-mcp .sync-activity summary');s.click();
        return s.parentNode.open && Number(s.querySelector('span').textContent)>0 &&
            getComputedStyle(s,'::before').maskImage.includes('kivo-chevron') && q('.mc-stop').hidden""")
    assert js("""const key="cardbrowser.mcp.activity.v1";
      const entries=JSON.parse(Services.prefs.getStringPref(key));
      if(entries.length!==60 || !entries.every(e=>Object.keys(e).sort().join()==="at,name,status,tool"))return false;
      if(JSON.stringify(entries).includes("Background test")||m.database.data.includes("cardbrowser.mcp."))return false;
      const clear=q("#mc-clear-activity");
      if(!clear.getBoundingClientRect().width || clear.parentElement.scrollWidth>clear.parentElement.clientWidth)return false;
      clear.click();
      return !Services.prefs.prefHasUserValue(key)&&q("#mc-clear-activity").hidden &&
        q("#settings-mcp .sync-activity summary span").textContent==="0";""")
    print("PASS scoped MCP, key removal, activity limit and clearing")


if __name__=="__main__":
    with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
        with ThreadingHTTPServer(("127.0.0.1",0),Fixture) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            site=f"http://127.0.0.1:{server.server_port}"
            try:
                demo.SITES=[site+"/front"]*3
                with mcp_profile(Path(tmp)/"mcp") as js:
                    exercise(js,site)
            finally:
                server.shutdown()
