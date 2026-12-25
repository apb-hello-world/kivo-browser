"""End-to-end MCP test using only a disposable profile and synthetic data."""
import base64, json, os, queue, subprocess, tempfile, threading, time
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
        if self.path == "/application":
            self.wfile.write(b"""
              <form id="application" onsubmit="event.preventDefault();document.title='Submitted'">
                <label for="app">App Name</label><input id="app" name="app">
                <span id="bundleLabel">Bundle ID</span><input aria-labelledby="bundleLabel" id="bundle">
                <label>Website</label><div><input type="url" id="website"></div>
                <label>Comments <textarea id="details">private initial text</textarea></label>
                <label><input id="tips" type="checkbox">Show tips</label>
                <label><input id="terms" type="checkbox">I agree to the terms</label>
                <fieldset><legend>Grant administrator access?</legend>
                  <label><input id="grant" type="checkbox" aria-label="Option">I confirm</label>
                </fieldset>
                <label><input id="unknown" type="checkbox" required>Continue</label>
                <button type="button" onclick="document.title='Deleted'">Delete account</button>
                <button type="button" onclick="document.title='Ordered'">Place order</button>
                <fieldset><legend>Published?</legend>
                  <label><input type="radio" name="published" id="yes">Yes</label>
                  <label><input type="radio" name="published" id="no">No</label>
                </fieldset>
                <label>Team <select id="team"><option>Choose</option><option>Example</option></select></label>
                <button type="button" onclick="document.title='Reviewed'">Review</button>
                <div role="switch" aria-checked="false" onclick="this.setAttribute('aria-checked','true')">Alerts</div>
                <label>Start date <input type="date" id="start"></label>
                <button type="button" onclick="history.pushState({}, '', '/application/next')">Next step</button>
                <button>Send application</button>
              </form>
              <form id="sensitive">
                <input aria-label="Other form">
                <input autocomplete="cc-number"><input type="password"><input autocomplete="one-time-code">
                <input placeholder="API key"><button>Protected submission</button>
              </form>
            """)
            self.wfile.write(b"""<script>const tips=document.querySelector('#tips');
            document.body.dataset.events='';
            for (const name of ['click','input','change'])
                tips.addEventListener(name,()=>document.body.dataset.events+=name+',');
            document.querySelector('#yes').addEventListener('click',()=>document.body.dataset.published=true);
            tips.addEventListener('click',()=>document.body.dataset.validPlatform=tips.checked);</script>""")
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


def check_inbox(js,token):
    # Use independent authenticated transports. A single connection already
    # serializes requests before they reach the approval UI.
    js("""q('#mcp-create').click();const d=q('#mcp-config');
      d.querySelector('input').value='Queue test';
      d.querySelector('.mc-scopes input').click();
      d.querySelector('details select').value='ask';
      d.querySelector('.mc-primary').click()""")
    wait(js,"document.querySelectorAll('.mc-panel')[1]?.querySelector('small')?.textContent==='Ready'")
    second=run(js,"""const g=JSON.parse(Services.prefs.getStringPref("cardbrowser.mcp.connections.v1"))[1];
      const b=await Components.classes["@mozilla.org/security/oskeystore;1"].getService(Components.interfaces.nsIOSKeyStore).asyncDecryptBytes("Kivo MCP "+g.id,g.wrapped);
      return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')""")
    def send(proc,method,i,**params):
        msg=dict(jsonrpc="2.0",method=method,params=params)
        if i: msg["id"]=i
        proc.stdin.write(json.dumps(msg)+"\n")
        proc.stdin.flush()
    with client(token) as first,client(second) as other:
        js("""window.sizes=[];
            window.onInbox=()=>sizes.push(m.mcp.pendingApprovals().length);
            window.addEventListener('KivoMCPApprovalsChanged',onInbox)""")
        for i,proc in enumerate((first,other),1):
            send(proc,"initialize",1,protocolVersion="2025-11-25")
            send(proc,"notifications/initialized",None)
            send(proc,"tools/call",2,name="list_flows",arguments={})
            wait(js,"m.mcp.pendingApprovals().length==="+str(i))
        assert js("""const [a,b]=m.mcp.pendingApprovals();
          return a.id!==b.id&&b.agent==='Queue test'&&q('#mcp-indicator').textContent==='MCP · 2'&&
            document.querySelectorAll('#mcp-request').length===1&&q('#mcp-request h2').textContent.startsWith(a.agent)""")
        send(first,"notifications/cancelled",None,requestId=2)
        wait(js,"q('#mcp-request h2')?.textContent.startsWith('Queue test')")
        js("q('#mcp-request .mc-primary').click()")
        wait(js,"!q('#mcp-request') && !m.mcp.pendingApprovals().length")
        assert js("window.removeEventListener('KivoMCPApprovalsChanged',onInbox);return sizes.join()==='1,2,1,0'")
    wait(js,"Array.from(document.querySelectorAll('.mc-panel')).every(d=>d.querySelector('small').textContent==='Ready')")
    js("""const cmd=t=>Array.from(document.querySelectorAll('.mc-panel')[1].querySelectorAll('button')).find(x=>x.textContent===t).click();
       cmd('Revoke');cmd('Confirm revoke')""")
    wait(js,"document.querySelectorAll('.mc-panel').length===1")
    print("PASS simultaneous requests, cancellation and next approval")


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
      const cleanup=Array.from(d.querySelectorAll('details select')).at(-1);
      if(cleanup.value!=='deny'||q('#mc-routine-mode').checked)throw Error("Unsafe defaults");
      cleanup.value='allow';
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
                if callable(button):
                    button()
                elif button=="block-site":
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
        assert "close_temporary_card" in names
        extra=call("open_card",flowId=flow,url=site+"/extra")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0]?.label==='Background test'")
        assert js("""window.tree=()=>{const root=document.createElement('div');
          m.renderTree(root,m.flows.find(f=>f.name==='Kivo Work'));return root};
          return tree().querySelectorAll('.mc-temporary .tree-row').length===1""")
        assert call("close_temporary_card",id=extra["id"])["requested"]
        wait(js,"!tree().querySelector('.mc-temporary')")
        card=call("open_card",flowId=flow,url=site+"/")
        cid=card["id"]
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0]?.label==='Background test'")
        js("tree().querySelector('.mc-temporary-head button').click()")
        assert js("return !tree().querySelector('.mc-temporary')")
        call("close_temporary_card",True,id=cid)
        print("PASS temporary section, scoped cleanup and Keep all")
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
        def review_changes(count=1, deny=False, expected=None, mutate=None):
            assert js("""const d=q('#mcp-request');
                return !d.querySelector('.mc-page,.mc-routine') && d.querySelector('.mc-primary').disabled &&
                    d.querySelectorAll('.mc-confirm input:not(:checked)').length===COUNT""".replace("COUNT",str(count)))
            if expected:
                assert expected in js("return q('#mcp-request').textContent")
            if count==2 and os.environ.get("KIVO_REVIEW_SCREENSHOT"):
                time.sleep(.2)
                Path(os.environ["KIVO_REVIEW_SCREENSHOT"]).write_bytes(base64.b64decode(
                    js.call("WebDriver:TakeScreenshot",full=False)["value"]))
            for i in range(count):
                assert js("return q('#mcp-request .mc-primary').disabled")
                js("q('#mcp-request .mc-confirm input:not(:checked)').click()")
            assert not js("return q('#mcp-request .mc-primary').disabled")
            if mutate:
                foreground(mutate)
            if deny:
                js("q('#mcp-request button:not(.mc-primary)').click()")
            else:
                js("q('#mcp-request .mc-primary').click()")
        call("select_option",button=review_changes,id=cid,ref=next(e["ref"] for e in controls if e["tag"]=="select"),index=1)
        call("go_back",button=".mc-primary",id=cid)
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/'")
        call("go_forward",button=".mc-primary",id=cid)
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/form'")
        call("navigate_card",button=".mc-primary",id=cid,url=site+"/application")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/application'")
        assert foreground("""const t=document.getElementById('typing');
          return document.activeElement===t&&t.value==='forexground'&&t.selectionStart===5""")
        def switch(index):
            js.call("Marionette:SetContext",value="content")
            try:
                handles=js.call("WebDriver:GetWindowHandles")
                js.call("WebDriver:SwitchToWindow",handle=handles[index])
            finally:
                js.call("Marionette:SetContext",value="chrome")
        index=js("return Array.from(gBrowser.tabs).indexOf(gBrowser.selectedTab)")
        switch(js("return Array.from(gBrowser.tabs).indexOf(m.flows.find(f=>f.name==='Kivo Work').tabs[0])"))
        wait(js,"gBrowser.selectedBrowser.currentURI.pathQueryRef==='/application'")
        def form_refs():
            data=call("inspect_page",id=cid)
            assert "private initial text" not in json.dumps(data)
            assert len([e for e in data if e["tag"]=="input"])==11,data
            assert next(e for e in data if e["label"]=="No")["group"]=="Published?"
            return {e["label"]:e["ref"] for e in data}
        refs=form_refs()
        edits=[dict(ref=refs["App Name"],text="Example browser"),dict(ref=refs["Bundle ID"],text="example.browser"),
               dict(ref=refs["Website"],text="https://example.org"),dict(ref=refs["Comments"],text="Testing"),
               dict(ref=refs["No"],checked=True),dict(ref=refs["Show tips"],checked=True),dict(ref=refs["Team"],index=1)]
        def approve(mutation=None):
            assert js("""const prompt=q('#mcp-request');
                return prompt.querySelectorAll('.mc-review>div').length===7 &&
                 prompt.textContent.includes('Current card') && prompt.textContent.includes('Example browser') &&
                 !prompt.textContent.includes('private initial text')""")
            if mutation:
                foreground(mutation)
            js("q('#mcp-request .mc-primary').click()")
        call("scroll_page",True,id=cid,delta=40)
        call("fill_form",True,id=cid,fields=edits+[edits[0]])
        call("fill_form",True,id=cid,fields=edits+[dict(ref=refs["Other form"],text="blocked")])
        call("fill_form",True,"button:not(.mc-primary)",id=cid,fields=edits)
        call("fill_form",True,lambda:approve("document.querySelector('#bundle').value='manual'"),id=cid,fields=edits)
        assert foreground("return document.querySelector('#app').value===''&&document.querySelector('#bundle').value==='manual'")
        foreground("const e=document.querySelector('#bundle');e.focus();e.setSelectionRange(1,1)")
        def wait_for_approval():
            # A ping must work while a decision blocks further tool calls.
            p.stdin.write(json.dumps(dict(jsonrpc="2.0",id="health",method="ping"))+"\n")
            p.stdin.flush()
            pong=out.get(timeout=5)
            assert pong["id"]=="health" and pong["result"]=={},pong
            if os.environ.get("KIVO_TEST_LONG_APPROVAL"):
                time.sleep(48)
                assert out.empty() and js("return !!q('#mcp-request .mc-primary')")
                print("PASS form review still pending after 48 seconds")
            approve()
        call("fill_form",button=wait_for_approval,id=cid,fields=edits)
        assert foreground("""const q=s=>document.querySelector(s);
            return q('#app').value==='Example browser' && q('#no').checked && q('#tips').checked &&
              q('#team').selectedIndex===1 && q('#details').value==='Testing' && document.activeElement===q('#bundle')""")
        call("set_checked",button=".mc-primary",id=cid,ref=refs["Show tips"],checked=False)
        assert foreground("return !document.querySelector('#tips').checked")
        # One page grant covers legacy single-field requests and native controls.
        call("fill_field",button=".mc-page",id=cid,ref=refs["App Name"],text="One prompt")
        refs=form_refs()
        call("fill_field",id=cid,ref=refs["Bundle ID"],text="example.new")
        call("click_element",id=cid,ref=refs["Show tips"])
        call("set_checked",id=cid,ref=refs["Yes"],checked=True)
        call("select_option",id=cid,ref=refs["Team"],index=0)
        call("fill_form",id=cid,fields=[dict(ref=refs["Start date"],text="2026-12-24")])
        assert foreground("""const q=s=>document.querySelector(s);
            return q('#app').value==='One prompt' && q('#bundle').value==='example.new' &&
              q('#tips').checked && q('#yes').checked && q('#team').selectedIndex===0 &&
              q('#start').value==='2026-12-24'""")
        # Neither an existing page grant nor using the legacy click tool
        # substitutes for reviewing commitments. A mixed batch is atomic.
        mixed=[dict(ref=refs["App Name"],text="Mixed batch"),
               dict(ref=refs["I agree to the terms"],checked=True),
               dict(ref=refs["Option"],checked=True)]
        call("fill_form",True,lambda:review_changes(2,True,"Grant administrator access?"),id=cid,fields=mixed)
        call("fill_form",True,lambda:review_changes(2,False,"I confirm",
            "document.querySelector('#grant').closest('fieldset').querySelector('legend').textContent='Grant owner access?'"),
            id=cid,fields=mixed)
        assert foreground("return document.querySelector('#app').value==='One prompt' && !document.querySelector('#terms').checked")
        call("fill_form",button=lambda:review_changes(2,False,"Grant owner access?"),id=cid,fields=mixed)
        assert foreground("return document.querySelector('#app').value==='Mixed batch' && document.querySelector('#terms').checked && document.querySelector('#grant').checked")
        call("click_element",True,lambda:review_changes(1,True,"Declaration or agreement"),id=cid,ref=refs["I agree to the terms"])
        call("set_checked",True,lambda:review_changes(1,True,"Required or unclear"),id=cid,ref=refs["Continue"],checked=True)
        assert foreground("return !document.querySelector('#unknown').checked")
        call("set_checked",button=review_changes,id=cid,ref=refs["Continue"],checked=True)
        call("fill_field",True,lambda:review_changes(1,True,"Changes billing contact"),id=cid,
             ref=refs["App Name"],text="Other",reviewReason="Changes billing contact")
        for label,warning in [("Delete account","Deletion"),("Place order","Money")]:
            call("click_element",True,lambda:review_changes(1,True,warning),id=cid,ref=refs[label])
        assert foreground("return !['Deleted','Ordered'].includes(document.title)")
        print("PASS grouped confirmations, changed statement, legacy clicks, agent escalation, purchase and deletion")
        def approve_widget():
            assert js("return !q('#mcp-request .mc-page')")
            js("q('#mcp-request .mc-primary').click()")
        call("click_element",button=approve_widget,id=cid,ref=refs["Alerts"])
        assert foreground("return document.querySelector('[role=switch]').getAttribute('aria-checked')==='true'")
        call("click_element",button=".mc-primary",id=cid,ref=refs["Review"])
        call("click_element",True,id=cid,ref=refs["Send application"])
        call("submit_form",True,id=cid,ref=refs["Protected submission"])
        call("submit_form",True,"button:not(.mc-primary)",id=cid,ref=refs["Send application"])
        assert foreground("return document.title==='Reviewed'")
        def change_before_submit():
            assert js("return q('#mcp-request .mc-primary').textContent==='Submit once'")
            review_changes(mutate="document.querySelector('#bundle').value='manually.changed'")
        call("submit_form",True,change_before_submit,id=cid,ref=refs["Send application"])
        assert foreground("return document.title==='Reviewed'")
        call("submit_form",button=review_changes,id=cid,ref=refs["Send application"])
        assert foreground("return document.title==='Submitted'")
        js("q('#mcp-indicator').click()")
        assert js("""const menu=q('#mcp-activity:popover-open');
            const bounds=s=>menu.querySelector(s).getBoundingClientRect();
            menu.querySelector('.mc-page-access small').textContent='https://developer.apple.com';
            return bounds('.mc-client > button').bottom+8<=bounds('.mc-end-page').top &&
              bounds('.mc-page-access small').right+8<=bounds('.mc-end-page').left &&
              menu.scrollWidth<=menu.clientWidth""")
        if os.environ.get("KIVO_ACTIVITY_SCREENSHOT"):
            time.sleep(.25)
            Path(os.environ["KIVO_ACTIVITY_SCREENSHOT"]).write_bytes(base64.b64decode(
                js.call("WebDriver:TakeScreenshot",full=False)["value"]))
        # Emulate native light dismissal before the second mouse click.
        js("""const trigger=q('#mcp-indicator');
            trigger.dispatchEvent(new PointerEvent('pointerdown',{button:0}));
            q('#mcp-activity:popover-open')?.hidePopover();
            trigger.dispatchEvent(new MouseEvent('click',{detail:1}))""")
        wait(js,"!q('#mcp-activity')")
        assert js("return q('#mcp-indicator').getAttribute('aria-expanded')==='false'")
        js("q('#mcp-indicator').click();q('#mcp-indicator').click()")
        wait(js,"!q('#mcp-activity')")
        js("q('#mcp-indicator').click();q('#mcp-activity:popover-open .mc-end-page').click()")
        print("PASS activity menu spacing, mouse and keyboard toggle")
        call("set_checked",True,"button:not(.mc-primary)",id=cid,ref=refs["Show tips"],checked=False)
        assert foreground("return document.querySelector('#tips').checked")
        call("set_checked",button=".mc-page",id=cid,ref=refs["Show tips"],checked=False)
        foreground("history.pushState({}, '', '/application/step2');history.replaceState({}, '', '/application')")
        call("set_checked",True,"button:not(.mc-primary)",id=cid,ref=refs["Show tips"],checked=True)
        # The same URL after a full reload also needs fresh permission.
        call("set_checked",button=".mc-page",id=cid,ref=refs["Show tips"],checked=True)
        old_window=js("return gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.innerWindowId")
        foreground("location.reload()")
        wait(js,f"gBrowser.selectedBrowser.browsingContext.currentWindowGlobal?.innerWindowId!=={old_window} && !gBrowser.selectedBrowser.webProgress.isLoadingDocument")
        refs=form_refs()
        call("set_checked",True,"button:not(.mc-primary)",id=cid,ref=refs["Show tips"],checked=True)
        # Gecko may restore the prior checked state on reload.
        foreground("document.querySelector('#tips').checked=false;document.querySelector('#no').checked=true")
        # Framework-style validation listens for click, not just change.
        call("set_checked",button=".mc-routine",id=cid,ref=refs["Show tips"],checked=True)
        call("set_checked",id=cid,ref=refs["Show tips"],checked=True)
        observed=foreground("return [document.body.dataset.validPlatform,document.body.dataset.events]")
        assert observed==["true","click,input,change,"],observed
        call("fill_form",id=cid,fields=[dict(ref=refs["Yes"],checked=True)])
        assert foreground("return document.body.dataset.published==='true' && document.querySelector('#yes').checked")
        result=call("click_element",id=cid,ref=refs["Next step"])
        assert result["clicked"] and foreground("return location.pathname==='/application/next'")
        print("PASS approved click advancing a same-document form")
        refs=form_refs()
        call("fill_field",id=cid,ref=refs["App Name"],text="Second step")
        call("click_element",id=cid,ref=refs["Show tips"])
        assert foreground("return document.body.dataset.validPlatform==='false' && document.body.dataset.events==='click,input,change,click,input,change,'")
        foreground("document.querySelector('#tips').addEventListener('click',e=>e.preventDefault(),{once:true})")
        call("set_checked",True,id=cid,ref=refs["Show tips"],checked=True)
        assert foreground("return !document.querySelector('#tips').checked && document.body.dataset.events.endsWith('change,click,')")
        print("PASS native checkbox and radio activation, idempotent requests and site veto")
        for label,warning in [("Delete account","Deletion"),("Place order","Money"),("I agree to the terms","Declaration")]:
            call("click_element",True,lambda:review_changes(1,True,warning),id=cid,ref=refs[label])
        call("click_element",True,"button:not(.mc-primary)",id=cid,ref=refs["Review"])
        call("submit_form",True,lambda:review_changes(1,True,"Send or publish"),id=cid,ref=refs["Send application"])
        assert foreground("return document.querySelector('#app').value==='Second step' && document.title==='Background test'")
        print("PASS page edits, legacy toggles, custom switch, revocation, navigation and reload")
        switch(index)
        wait(js,"orig===m.identity(gBrowser.selectedTab)")
        print("PASS selected form, labels, single approval, stale edit, protected fields and separate submit")
        call("navigate_card",True,"button:not(.mc-primary)",id=cid,url=site+"/delete-account")
        call("navigate_card",id=cid,url=site+"/application")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.pathQueryRef==='/application' && !m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.webProgress.isLoadingDocument")
        refs=form_refs()
        call("set_checked",id=cid,ref=refs["Show tips"],checked=True)
        js("q('#mcp-indicator').click();q('#mcp-activity:popover-open .mc-end-site').click()")
        call("set_checked",True,"button:not(.mc-primary)",id=cid,ref=refs["Show tips"],checked=False)
        print("PASS routine site actions across steps and documents, individual risk checks and revocation")
        call("navigate_card",button=".mc-primary",id=cid,url=site+"/redirect")
        wait(js,"m.flows.find(f=>f.name==='Kivo Work').tabs[0].linkedBrowser.currentURI.host==='localhost'")
        call("read_page",True,id=cid)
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
    def initialize():
        threading.Thread(target=reader,daemon=True).start()
        rpc("initialize",dict(protocolVersion="2025-11-25"))
        rpc("notifications/initialized")
    js("""cmd('Edit');q('#mc-routine-mode').click();
       q('#mcp-config').querySelectorAll('details select')[2].value='ask';
       q('#mcp-config .mc-primary').click()""")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        initialize()
        auto=call("open_card",flowId=flow,url=site+"/application")["id"]
        wait(js,"tree().querySelector('.mc-temporary .tree-row')?.cardTab?.label==='Background test'")
        assert call("read_page",id=auto)["title"]=="Background test"
        fields={e["label"]:e["ref"] for e in call("inspect_page",id=auto)}
        call("fill_field",id=auto,ref=fields["App Name"],text="Routine")
        call("close_temporary_card",True,id=auto)
        call("click_element",True,lambda:review_changes(1,True,"Deletion"),id=auto,ref=fields["Delete account"])
        call("submit_form",True,lambda:review_changes(1,True,"Send or publish"),id=auto,ref=fields["Send application"])
        call("open_card",True,"button:not(.mc-primary)",flowId=flow,url=site+"/checkout")
        js("gBrowser.removeTab(tree().querySelector('.mc-temporary .tree-row').cardTab,{animate:false})")
        stale=call("open_card",flowId=flow,url=site+"/extra")["id"]
        wait(js,"tree().querySelector('.mc-temporary .tree-row')?.cardTab?.label==='Background test'")
    wait(js,ready)
    js("""cmd('Edit');if(!q('#mc-routine-mode').checked)throw Error("Missing saved policy");
       q('#mc-routine-mode').click();q('#mc-site-mode').value='ask';
       q('#mcp-config textarea').value='';
       q('#mcp-config').querySelectorAll('details select')[2].value='ask';
       q('#mcp-config .mc-primary').click();
       window.flashes=0;const request=window.getAttention.bind(window);
       window.getAttention=()=>{window.flashes++;request()};""")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        initialize()
        call("close_temporary_card",True,id=stale)
        js("gBrowser.removeTab(tree().querySelector('.mc-temporary .tree-row').cardTab,{animate:false})")
        print("PASS routine opt-in, mandatory review, edited cards and expired cleanup ownership")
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
        call("open_card",button=".mc-routine",flowId=flow,url=site.replace('127.0.0.1','localhost')+"/extra")
        call("read_page",id=cid)
        call("open_card",True,"button:not(.mc-primary)",flowId=flow,url="http://localhost:5555/")
    wait(js,ready)
    with client(token) as p:
        out=queue.Queue()
        initialize()
        # A client cancellation clears the pending request without authorizing a site.
        p.stdin.write(json.dumps(dict(jsonrpc="2.0",id="cancel-me",method="tools/call",
            params=dict(name="read_page",arguments=dict(id=cid))))+"\n")
        p.stdin.flush()
        wait(js,"!!q('#mcp-request .mc-session')")
        assert js("""const items=m.mcp.pendingApprovals(),a=items[0];
          return items.length===1&&Object.isFrozen(a)&&a.kind==='website'&&a.tool==='read_page'&&
            Object.keys(a).sort().join()==='agent,createdAt,id,kind,tool,version'""")
        rpc("notifications/cancelled",dict(requestId="cancel-me"))
        wait(js,"!q('#mcp-request') && !q('.mc-pending')")
        assert js("return !m.mcp.pendingApprovals().length")
        cancelled=out.get(timeout=5)
        assert cancelled["id"]=="cancel-me" and cancelled["result"]["isError"],cancelled
        call("read_page",button=".mc-always",id=cid)
        call("read_page",id=cid)
        print("PASS cancelled review dismissed without granting access")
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
    wait(js,ready)
    js("""cmd('Edit');q('#mcp-config details select').value='ask';q('#mcp-config .mc-primary').click()""")
    wait(js,ready)
    check_inbox(js,token)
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
