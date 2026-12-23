"""Real Kivo chrome and disposable local Cloud service. Pass a Cloud checkout."""
import sys, json, os, tempfile, threading, subprocess
from contextlib import contextmanager
from pathlib import Path
from wsgiref.simple_server import make_server, WSGIRequestHandler
from storage_test import browser, demo, run, wait
if not __debug__:
    raise RuntimeError("Assertions required for disposable Cloud profiles")
for setting in ("KIVO_MFA_KEY_FILE", "KIVO_FIRST_RUN", "KIVO_BACKUPS", "KIVO_BUILD_VERSION"):
    os.environ.pop(setting, None)
sys.path.insert(0, str(Path(sys.argv[1]).resolve()))
import cloud

class Quiet(WSGIRequestHandler):
    def log_message(self, *args):
        pass

demo.SITES=["https://example.invalid/"]
demo.PREFS+='user_pref("cardbrowser.firstFlight.v1",true);\n'
origin="https://cloud.example.invalid"
url=origin+"/v1/home"
password="only a test password"
ready="q('.sync-state').textContent==='In sync'"
def cli(*args):
    return subprocess.check_output([sys.executable,cloud.__file__,*args],text=True).strip()

@contextmanager
def cloud_browser(name):
    # Profile teardown alone leaves remembered test keys in the OS key store.
    profile=root/name
    assert profile.parent == root and not profile.exists()
    with browser(profile) as js:
        assert Path(js("return PathUtils.profileDir")).samefile(profile)
        try:
            yield js
        finally:
            run(js, """
              const store=Cc["@mozilla.org/security/oskeystore;1"].getService(Ci.nsIOSKeyStore);
              const branch=Services.prefs.getBranch("kivo.localSync.");
              const labels=branch.getChildList("Kivo Sync ").filter(
                key=>/^Kivo Sync [a-f0-9-]{36} [a-f0-9-]{36}$/.test(key));
              for(const key of branch.getChildList("cloud."+encodeURIComponent("https://cloud.example.invalid/v1/"))){
                const {label}=JSON.parse(branch.getStringPref(key));
                if(/^Kivo Cloud [a-f0-9-]{36}$/.test(label))labels.push(label);
              }
              for(const label of labels){
                if(await store.asyncSecretAvailable(label))await store.asyncDeleteSecret(label);
                if(await store.asyncSecretAvailable(label))throw Error("Test key cleanup failed");
              }
            """)

def init(js):
    js("""window.q=s=>document.querySelector(s);q('#sync-indicator').click();
        const real=window.fetch.bind(window);
        window.fetch=(url,...args)=>real(typeof url==='string'?url.replace('https://cloud.example.invalid','http://127.0.0.1:"""+str(server.server_port)+"""'):url,...args);
        window.clickText=text=>[...document.querySelectorAll('#settings-sync button,#sync-review button')].find(b=>b.textContent.startsWith(text)).click()""")

def form(js,name,pw=password):
    wait(js,"q('#sync-password:not([aria-busy]) form')")
    js("""const f=q('#sync-password form'), inputs=f.querySelectorAll('input');
        for(const i of inputs){
          if(i.type==='url')i.value='https://cloud.example.invalid';
          if(i.type==='text')i.value="""+json.dumps(name)+""";
          if(i.type==='password')i.value="""+json.dumps(pw)+""";
          if(i.type==='checkbox')i.checked=false;
        }
        f.requestSubmit()""")

def ok(js,title):
    wait(js,"q('#sync-review h2')?.textContent==="+json.dumps(title))
    js("q('#sync-review .primary').click()")

def test(a,b,c):
    for js in a,b,c:init(js)
    vault=root/"local"
    vault.mkdir()
    cli("create","original")
    key=cli("invite","original","desktop")
    run(a,"await m.files.add([new window.File(['original content'],'test.txt')]);")
    assert run(a,"return await m.folderSync.connect("+json.dumps(str(vault))+",'previous phrase',true,()=>true,true)")
    a("clickText('Copy to Kivo Cloud')")
    wait(a,"q('#sync-review input[type=url]')")
    a("q('#sync-review input[type=url]').value='"+url+"';q('#sync-review input[type=password]').value='"+key+"';q('#sync-review .primary').click()")
    ok(a,"Copy and switch storage?")
    wait(a,"JSON.parse(m.database.syncState).folder==='"+url+"' && "+ready)
    cli("grant","original","desktop")
    cli("claim-owner","original","desktop")
    a("clickText('Cloud devices')")
    wait(a,"q('.cloud-access')")
    a("clickText('Set up server owner')")
    form(a,"owner")
    ok(a,"Server owner linked")
    wait(a,"q('.sync-account h3').textContent.includes('owner')")
    print("PASS linked existing encrypted vault")
    b("clickText('Sign in to Kivo Cloud')")
    form(b,"owner","incorrect test password")
    wait(b,"m.folderSync.status.includes('authenticate')")
    b("clickText('Sign in to Kivo Cloud')")
    form(b,"owner")
    ok(b,"Review Kivo Sync")
    wait(b,ready)
    assert run(b,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='original content'")
    b("m.folderSync.pause();clickText('Sign in to Kivo Cloud')")
    form(b,"owner")
    wait(b,ready)
    b("clickText('Cloud devices')")
    wait(b,"q('.cloud-access')")
    assert b("return q('.cloud-list').textContent.includes('Windows')")
    a("clickText('Sync now')")
    wait(a,"q('#cloud-security-notice')")
    a("q('#cloud-security-notice .kl-link').click()")
    wait(a,"q('.security-history')")
    assert a("return q('.security-history').textContent.includes('Signed in')")
    a("q('.cloud-access footer button').click()")
    wait(a,"!q('#cloud-security-notice')")
    print("PASS cross-profile sign-in notice, event history and session platform")
    b("clickText('Invite someone')")
    ok(b,"Invite someone")
    wait(b,"q('.cloud-invite input')")
    link=b("return q('.cloud-invite input').value")
    b("q('#sync-review .primary').click()")
    print("PASS wrong password, sign in from second profile and original attachment")
    assert not c("return m.portableURL("+json.dumps(link)+")")
    assert c("return m.library.externalFloat("+json.dumps(link)+",{})")
    form(c,"member")
    ok(c,"Review Kivo Sync")
    wait(c,"q('.sync-code')")
    initial=c("return q('.sync-code').textContent")
    c("q('#sync-review footer button').click()")
    wait(c,ready)
    assert not c("return JSON.parse(m.database.data).notes.length")
    c("clickText('Cloud devices')")
    wait(c,"q('.cloud-access')")
    assert c("return !q('.cloud-access').textContent.includes('Invite someone')")
    print("PASS independent invitation signup, recovery key and account isolation")
    c("q('.cloud-access footer button').click()")
    wait(c,ready)
    c("clickText('Account and security')")
    wait(c,"q('.cloud-access')")
    c("clickText('Enable password recovery')")
    form(c,"",password)
    form(c,"",initial)
    ok(c,"Account updated")
    print("PASS enabled K43 recovery")
    run(c,"await m.files.add([new window.File(['recovery payload'],'restore.txt')]);")
    c("clickText('Sync now')")
    wait(c,ready)
    c("q('.sync-rotate').click()")
    ok(c,"Rotate vault key?")
    form(c,"","separate vault phrase")
    form(c,"",password)
    wait(c,"q('.sync-code')")
    current=c("return q('.sync-code').textContent")
    assert initial!=current
    c("q('#sync-review footer button').click()")
    wait(c,ready)
    c("m.folderSync.pause();clickText('Sign in to Kivo Cloud')")
    form(c,"member")
    wait(c,ready)
    print("PASS account login after vault rotation")
    c("m.folderSync.pause();clickText('Forgot account password?')")
    form(c,"member",initial)
    form(c,"","new test password")
    wait(c,"m.folderSync.status.includes('recovery key')")
    c("clickText('Forgot account password?')")
    form(c,"member",current)
    form(c,"","new test password")
    ok(c,"Password reset")
    c("clickText('Sign in to Kivo Cloud')")
    form(c,"member",password)
    wait(c,"m.folderSync.status.includes('authenticate')")
    c("clickText('Sign in to Kivo Cloud')")
    form(c,"member","new test password")
    wait(c,ready)
    assert run(c,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='recovery payload'")
    print("PASS old key denied, reset, old password denied, attachment preserved")
    with cloud_browser("fresh") as fresh:
        init(fresh)
        fresh("clickText('Sign in to Kivo Cloud')")
        form(fresh,"member","new test password")
        ok(fresh,"Review Kivo Sync")
        wait(fresh,ready)
        assert run(fresh,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='recovery payload'")
        fresh("clickText('Disconnect storage')")
        ok(fresh,"Disconnect sync?")
        print("PASS restored attachment from server into a fresh profile")
    with cloud.database() as db:
        assert db.execute("select count(*) from signups").fetchone()[0]==0
        assert db.execute("select count(*) from identities").fetchone()[0]==2
    def manage(label,secret=password):
        a("clickText('Account and security')")
        wait(a,"q('.cloud-access')")
        a("clickText("+json.dumps(label)+")")
        form(a,"",secret)
    manage("Sign out other devices")
    ok(a,"Account updated")
    with cloud.database() as db:
        assert db.execute("select count(*) from credentials where owner='original'").fetchone()[0]==1
    b("clickText('Cloud devices')")
    wait(b,"q('.sync-state').textContent==='Sign in required'")
    assert b("return q('.sync-account').hidden && !q('.sync-box .sync-controls button:not([hidden])').disabled")
    assert b("return document.querySelectorAll('#cloud-signout-notice').length===1")
    b("q('#card-options').hidePopover();q('#cloud-signout-notice .kl-link').click()")
    form(b,"owner")
    wait(b,ready)
    b("m.folderSync.pause()")
    assert b("return !q('#cloud-signout-notice')")
    print("PASS remote sign-out, sidebar sign-in and no notice on manual pause")
    manage("Change username")
    wait(a,"q('#sync-review input')")
    a("q('#sync-review input').value='renamed';q('#sync-review .primary').click()")
    ok(a,"Account updated")
    manage("Change password")
    form(a,"","changed owner password")
    ok(a,"Account updated")
    b("clickText('Sign in to Kivo Cloud')")
    form(b,"renamed","changed owner password")
    wait(b,ready)
    assert run(b,"const a=m.files.unique(JSON.parse(m.database.data))[0];return new TextDecoder().decode(await m.files.read(a))==='original content'")
    print("PASS renamed owner and password change preserve vault")
    cli("snapshot")
    test_admin(a,c)
    wait(a,ready)
    a("clickText('Cloud devices')")
    wait(a,"q('.cloud-list')")
    a("q('.cloud-list button').click()")
    ok(a,"Sign out this device?")
    wait(a,"q('.cloud-list')?.children.length===1")
    a("clickText('Done')")
    b("clickText('Sync now')")
    wait(b,"q('.sync-state').textContent==='Sign in required'")
    b("q('#cloud-signout-notice button:last-child').click()")
    b("q('#sync-indicator').click()")
    assert b("return !q('#cloud-signout-notice') && q('.sync-state').textContent==='Sign in required'")
    print("PASS single session sign-out and dismiss without clearing Sync warning")
    for js in a,b,c:
        wait(js,"[...document.querySelectorAll('#settings-sync button')].some(b=>!b.disabled && b.textContent.startsWith('Disconnect storage'))")
        js("clickText('Disconnect storage')")
        ok(js,"Disconnect sync?")
        wait(js,"!JSON.parse(m.database.syncState)")

def test_admin(a,c):
    def dashboard():
        wait(a,"q('.cloud-admin .admin-summary')")
        assert a("return q('.cloud-admin').scrollWidth<=q('.cloud-admin').clientWidth+1")
    def manage(button):
        dashboard()
        a("return [...q('.cloud-admin .cloud-list').children].find(row=>row.textContent.startsWith('member')).querySelector('button').click()")
        wait(a,"q('[aria-label=\"Manage account\"]')")
        a("clickText("+json.dumps(button)+")")
    def approve():
        form(a,"","changed owner password")
        dashboard()
        assert a("return !!q('.cloud-admin [role=status]')")
    def open_admin():
        wait(a,"[...document.querySelectorAll('#settings-sync button')].some(b=>!b.disabled&&!b.hidden&&b.textContent==='Server administration')")
        a("clickText('Server administration')")
        dashboard()
    a("if(!q('#fly'))m.picker.click()")
    wait(a,"q('#fly')")
    open_admin()
    assert a("return q('.cloud-admin').textContent.includes('49.3') && q('.cloud-admin').textContent.includes('Verified')")
    print("PASS database snapshot status and Cloud version")
    os.environ["KIVO_BACKUPS"]="1"
    with cloud.database() as db:
        db.execute("UPDATE server_backup SET heartbeat=unixepoch()")
    a("clickText('Refresh')")
    wait(a,"q('.cloud-admin')?.textContent.includes('Encrypted server backups')")
    assert a("return q('.cloud-admin h2').textContent==='Test Cloud'")
    a("clickText('Server maintenance')")
    wait(a,"q('.cloud-maintenance')")
    assert a("return q('.cloud-maintenance').textContent.includes('15 minutes') && q('.cloud-maintenance').textContent.includes('Compatible')")
    assert a("""const data={serverName:'private',version:'private',health:{protocol:1,extra:'private'},members:[{username:'private'}],
        maintenance:{issues:['private'],deviceCount:'private'},backups:{hours:'private',verified:'private'}};
        return !JSON.stringify(m.cloudDiagnostics(data)).includes('private')""")
    a("q('.cloud-maintenance footer button').click()")
    dashboard()
    print("PASS server name, maintenance checks, sanitized report and Back")
    import updates,time
    with cloud.database() as db:
        updates.command(db,"offer","49.3.1","a"*64,"Local patch",int(time.time()))
    a("clickText('Refresh')")
    wait(a,"q('.cloud-admin .admin-summary') && !q('.cloud-admin[aria-busy]')")
    a("clickText('Server maintenance')")
    wait(a,"q('.cloud-maintenance')?.textContent.includes('Review update')")
    a("clickText('Review update')")
    def point(selector,click=False):
        x,y=a("const r=q("+json.dumps(selector)+").getBoundingClientRect();return [Math.round(r.x+r.width/2), Math.round(r.y+r.height/2)]")
        actions=[dict(type="pointerMove",x=x,y=y,duration=0)]
        if click:actions.extend([dict(type="pointerDown",button=0),dict(type="pointerUp",button=0)])
        a.call("WebDriver:PerformActions",actions=[dict(type="pointer",id="mouse",parameters={"pointerType":"mouse"},actions=actions)])
    wait(a,"q('#sync-review h2')?.textContent==='Update Kivo Cloud?'")
    point('#sync-review .primary',True)
    wait(a,"q('#sync-password input')")
    def type_keys(text):
        a.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
            dict(type=kind,value=char) for char in text for kind in ("keyDown","keyUp")])])
    assert a("return document.activeElement===q('#sync-password input')")
    type_keys("changed")
    assert a("return q('#sync-password input').value==='changed'"), "Typing blocked over Flows"
    point('#sync-password input',True)
    type_keys(" owner password")
    assert a("return q('#sync-password input').value==='changed owner password' && !!q('#fly')")
    a("q('#sync-password form').requestSubmit()")
    wait(a,"q('.cloud-maintenance h2')?.textContent==='Updating Kivo Cloud'")
    with cloud.database() as db:
        assert updates.status(db,int(time.time()))["phase"]=="backup"
        assert db.execute("SELECT requested FROM server_backup").fetchone()==(1,)
        db.execute("UPDATE server_backup SET requested=0")
    with cloud.database() as db:
        updates.command(db,"rolled-back","49.3.1","a"*64,"Local patch",int(time.time()))
    wait(a,"q('.cloud-maintenance')?.textContent.includes('previous version is running')")
    a("q('.cloud-maintenance footer button').click()")
    wait(a,"!q('#sync-review')")
    open_admin()
    print("PASS owner approval, backup gate and rollback status")
    a("if(q('#fly'))m.picker.click()")

    a("clickText('Schedule')")
    wait(a,"q('#sync-review select')")
    point(".dialog-field")
    assert a("""const s=q('#server-backup-interval'),n=q('#server-backup-copies');
        return !s.matches(':hover') && getComputedStyle(s).appearance==='none' &&
          s.getBoundingClientRect().left-s.labels[0].getBoundingClientRect().right>=12 &&
          ['start','left'].includes(getComputedStyle(n).textAlign) && s.offsetWidth<115""")
    a("const s=q('#sync-review select');s.value='12';s.dispatchEvent(new Event('change'));q('#sync-review input').value=''")
    point('#server-backup-copies',True)
    a.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
        dict(type=kind,value=char) for char in "10" for kind in ("keyDown","keyUp")])])
    assert a("return q('#server-backup-copies').value==='10' && q('#server-backup-copies').getBoundingClientRect().top-q('#server-backup-interval').getBoundingClientRect().bottom>=10")
    point('#sync-review .primary',True)
    wait(a,"q('#sync-password input')")
    assert a("return document.activeElement===q('#sync-password input')")
    a.call("WebDriver:PerformActions",actions=[dict(type="key",id="kbd",actions=[
        dict(type=kind,value=char) for char in "changed owner password" for kind in ("keyDown","keyUp")])])
    assert a("return q('#sync-password input').value==='changed owner password'")
    a("q('#sync-password form').requestSubmit()")
    dashboard()
    print("PASS compact schedule fields, mouse Continue and immediate keyboard entry")
    a("clickText('Back up now')")
    wait(a,"q('.cloud-admin')?.textContent.includes('Queued')")
    with cloud.database() as db:
        assert db.execute("SELECT hours,keep,requested FROM server_backup").fetchone()==(12,10,1)
    a("clickText('Recovery guide')")
    wait(a,"q('#sync-review')?.textContent.includes('Recover a Cloud server')")
    a("q('#sync-review footer button').click()")
    dashboard()
    print("PASS owner backup schedule, queue and recovery guide")
    a("window.adminShell=q('.cloud-admin');window.lostBackdrop=false;adminShell.addEventListener('close',()=>window.lostBackdrop=true)")
    manage("Change storage limit")
    wait(a,"q('#sync-review input[type=number]')")
    a("q('#sync-review footer button').click()")
    dashboard()
    assert a("return !window.lostBackdrop && window.adminShell===q('.cloud-admin:modal')")
    a("clickText('Invite someone')")
    ok(a,"Invite someone")
    wait(a,"q('.cloud-invite input')")
    a("q('#sync-review .primary').click()")
    open_admin()
    a("clickText('Revoke invitation')")
    approve()
    assert not a("return q('.cloud-admin').textContent.includes('Revoke invitation')")
    a("window.adminShell=q('.cloud-admin');window.lostBackdrop=false;adminShell.addEventListener('close',()=>window.lostBackdrop=true)")
    manage("Change storage limit")
    wait(a,"q('#sync-review input[type=number]')")
    a("q('#sync-review input').value='2048';q('#sync-review .primary').click()")
    approve()
    assert a("return !window.lostBackdrop && window.adminShell===q('.cloud-admin:modal')")
    print("PASS continuous modal from administration through quota, password and refresh")
    manage("Make administrator")
    approve()
    with cloud.database() as db:
        assert db.execute("SELECT quota,admin FROM accounts JOIN identities ON id=owner WHERE username='member'").fetchone()==(2048<<20,1)
        token=db.execute("SELECT digest FROM credentials JOIN identities USING(owner) WHERE username='member'").fetchone()[0]
        assert cloud.administration(db,token,{"action":"demote","target":"original"},0)[0]==403
    manage("Remove administrator")
    approve()
    with cloud.database() as db:
        assert cloud.administration(db,token,{"action":"overview"},0)[0]==403
    c("m.folderSync.pause()")
    manage("Suspend account")
    approve()
    with cloud.database() as db:
        assert cloud.login(db,token) is None
    c("clickText('Sign in to Kivo Cloud')")
    form(c,"member","new test password")
    wait(c,"m.folderSync.status.includes('authenticate')")
    manage("Reactivate account")
    approve()
    a("clickText('Done')")
    c("clickText('Sign in to Kivo Cloud')")
    form(c,"member","new test password")
    wait(c,ready)
    print("PASS invitation cancellation, quota, protected owner, promotion, demotion, suspension and reactivation")

def test_install(a,b,c):
    init(a)
    os.environ["KIVO_FIRST_RUN"]="1"
    cloud.prepare_setup()
    setup=Path(cloud.DB+".setup")
    code=setup.read_text().strip()
    a("clickText('Set up a new server')")
    wait(a,"q('.cloud-install input')")
    a("q('.cloud-install input').value='http://cloud.example.invalid';q('.cloud-install .primary').click()")
    wait(a,"q('.cloud-install [role=status]')?.textContent.includes('HTTPS')")
    a("q('.cloud-install input').value='https://cloud.example.invalid';q('.cloud-install .primary').click()")
    wait(a,"q('.cloud-install input[type=password]')")
    a("const i=q('.cloud-install input');i.value="+json.dumps(code)+";i.dispatchEvent(new Event('input'));q('.cloud-install .primary').click()")
    form(a,"first-owner","short")
    assert a("return !!q('#sync-password [role=alert]').textContent && !!q('#sync-password form')")
    form(a,"first-owner")
    ok(a,"Review Kivo Sync")
    wait(a,"q('.sync-code')")
    a("window.firstKey=q('.sync-code').textContent;q('#sync-review .primary').click()")
    wait(a,"q('#sync-password footer')")
    a("[...q('#sync-password footer').querySelectorAll('button')].find(b=>b.textContent==='Back').click()")
    wait(a,"q('.sync-code')")
    assert a("return window.firstKey===q('.sync-code').textContent")
    a("delete window.firstKey;q('#sync-review footer button').click()")
    wait(a,ready)
    assert not setup.exists()
    cloud.prepare_setup()
    assert not setup.exists()
    with cloud.database() as db:
        assert cloud.setup_state(db)=="configured"
        assert db.execute("select count(*) from proprietor join identities using(owner) where admin=1").fetchone()==(1,)
        assert not db.execute("select 1 from signups where admin=1").fetchone()
    init(b)
    b("clickText('Set up a new server')")
    wait(b,"q('.cloud-install input')")
    b("q('.cloud-install input').value='https://cloud.example.invalid';q('.cloud-install .primary').click()")
    ok(b,"Server already configured")
    form(b,"first-owner")
    wait(b,"q('#sync-review h2')?.textContent==='Review Kivo Sync'")
    b("q('#sync-review footer button').click()")
    wait(b,"q('.sync-wizard .sync-back:not(:disabled)') && !q('#sync-review')")
    b("q('.sync-wizard .sync-back').click();clickText('Resume setup');clickText('Use passphrase')")
    form(b,"first-owner")
    wait(b,"q('#sync-review .remember-device input:checked')")
    prior=b("return m.syncOptions.enabled()")
    b("q('#sync-review .remember-device input').click()")
    ok(b,"Review Kivo Sync")
    wait(b,ready)
    assert b("return m.syncOptions.enabled()")==prior
    print("PASS resume setup, opt-out, HTTPS validation, first owner, consumed setup code, restart guard and second sign-in")

def test_factors(a,b,c):
    import pyotp
    for js in a,b,c:init(js)
    link=origin+"/invite#token="+cli("bootstrap")
    assert a("return m.library.externalFloat("+json.dumps(link)+",{})")
    form(a,"factor-test")
    ok(a,"Review Kivo Sync")
    wait(a,"q('.sync-code')")
    key=a("return q('.sync-code').textContent")
    a("q('#sync-review footer button').click()")
    wait(a,ready)
    def settings(label,secret=password):
        a("clickText('Account and security')")
        wait(a,"q('.cloud-access')")
        a("clickText("+json.dumps(label)+")")
        form(a,"",secret)
    def challenge(js):
        wait(js,"q('#sync-password:not([aria-busy]) h2')?.textContent==='Two-factor authentication'")
    def read_codes():
        wait(a,"q('.factor-codes pre')")
        codes=a("return q('.factor-codes pre').textContent").splitlines()
        assert len(set(codes))==10
        a("q('#sync-review .primary').click()")
        wait(a,ready)
        return codes
    settings("Enable password recovery")
    form(a,"",key)
    ok(a,"Account updated")
    b("clickText('Sign in to Kivo Cloud')")
    form(b,"factor-test")
    ok(b,"Review Kivo Sync")
    wait(b,ready)
    settings("Set up two-factor")
    wait(a,"q('.factor-setup img')?.naturalWidth>0")
    seed=a("return q('.factor-setup input').value")
    a("q('.factor-setup .primary').click()")
    wait(a,"q('#sync-password h2')?.textContent==='Verify your authenticator'")
    first=pyotp.TOTP(seed).now()
    form(a,"",first)
    codes=read_codes()
    with cloud.database() as db:
        assert db.execute("SELECT count(*) FROM backup_codes").fetchone()[0]==10
        assert seed.encode() not in db.execute("SELECT seed FROM authenticators").fetchone()[0]
    print("PASS QR enrollment, encrypted seed and ten backup codes")
    b("clickText('Sync now')")
    wait(b,"q('.sync-state').textContent==='Sign in required'")
    assert b("return q('.sync-account').hidden && !q('.sync-box').textContent.includes('request a new invitation')")
    b("q('#cloud-signout-notice .kl-link').click()")
    form(b,"factor-test")
    challenge(b)
    form(b,"",first)
    wait(b,"q('#sync-password:not([aria-busy]) p')?.textContent.includes('already used')")
    assert b("return !!q('#cloud-signout-notice')")
    form(b,"",codes[0])
    wait(b,ready)
    b("clickText('Account and security')")
    wait(b,"q('.cloud-status')")
    assert b("return !q('#cloud-signout-notice') && q('.cloud-access').textContent.includes('9 left')")
    b("q('.cloud-access footer button').click()")
    with cloud.database() as db:
        assert db.execute("SELECT count(*) FROM security_events WHERE kind='code'").fetchone()==(1,)
    print("PASS replay blocked, recovery code accepted and readiness updated")
    c("clickText('Forgot account password?')")
    form(c,"factor-test",key)
    form(c,"","new test password")
    challenge(c)
    form(c,"",codes[0])
    wait(c,"q('#sync-password:not([aria-busy]) p')?.textContent.includes('already used')")
    form(c,"",codes[1])
    ok(c,"Password reset")
    print("PASS password reset requires second factor, used code rejected")
    a("m.folderSync.pause();clickText('Sign in to Kivo Cloud')")
    form(a,"factor-test","new test password")
    challenge(a)
    import time
    # Let the next valid time step start before signing in.
    if pyotp.TOTP(seed).now()==first:
        time.sleep(31-time.time()%30)
    form(a,"",pyotp.TOTP(seed).now())
    wait(a,ready)
    settings("Replace recovery codes","new test password")
    challenge(a)
    form(a,"",codes[2])
    replacement=read_codes()
    assert not set(codes)&set(replacement)
    settings("Turn off two-factor","new test password")
    challenge(a)
    form(a,"",codes[3])
    wait(a,"q('#sync-password:not([aria-busy]) p')?.textContent.includes('already used')")
    form(a,"",replacement[0])
    ok(a,"Two-factor authentication is off")
    with cloud.database() as db:
        assert db.execute("SELECT count(*) FROM authenticators").fetchone()==(0,)
        assert db.execute("SELECT count(*) FROM backup_codes").fetchone()==(0,)
    print("PASS authenticator sign-in, code replacement, old codes rejected and disable")

with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    root=Path(tmp)
    os.environ["KIVO_SERVER_NAME"]="Test Cloud"
    os.environ["KIVO_DB"]=cloud.DB=str(root/"test.db")
    cloud.initialize()
    with make_server("127.0.0.1",0,cloud.app,handler_class=Quiet) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with cloud_browser("a") as a,cloud_browser("b") as b,cloud_browser("c") as c:
            try:(test_install if "--install" in sys.argv else test_factors if "--factors" in sys.argv else test)(a,b,c)
            except Exception:
                for js in a,b,c:print(js("return [m.folderSync.status,document.querySelector('#sync-review h2,#sync-password h2')?.textContent]"))
                raise
            finally:server.shutdown()
