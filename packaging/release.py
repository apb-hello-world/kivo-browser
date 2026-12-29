"""Windows release coordinator. Only the final reviewed assets go to GitHub."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import uuid

from mac_suite import BROWSER_TESTS, SYNC_DELETION_TESTS
from check_gecko_inputs import REVISION

ROOT=Path(__file__).resolve().parents[1]
REPO="apb-hello-world/kivo-browser"
REMOTE=f"Developer/macdev/repos/kivo/engine-{REVISION[:8]}.noindex"
SSH=["ssh","-T","-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","macdev"]

def run(*args):
    subprocess.run(args,cwd=ROOT,check=True)

def output(*args):
    return subprocess.check_output(args,cwd=ROOT,text=True).strip()

def ps(script,*args):
    run("pwsh","-NoProfile","-File",script,*args)

def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):h.update(block)
    return h.hexdigest()

def pair(path,scope,channel):
    manifest=path.with_name(path.name+".manifest")
    fields=manifest.read_text().split("|")
    expected="github" if channel=="stable" else channel
    if (len(fields)!=7 or fields[:3]!=["KIVO1",scope,expected] or
        not re.fullmatch(r"\d{14}",fields[3]) or fields[4]!=str(path.stat().st_size) or
        fields[5]!=digest(path).upper() or not re.fullmatch("[A-F0-9]{128}",fields[6])):
        raise ValueError("Release manifest mismatch: "+path.name)
    return [path,manifest]

def windows(opts):
    assets=[]
    for scope,name in [("user","KivoSetup"),("machine","KivoSetup-AllUsers")]:
        if opts.windows_scope not in ("both",scope):continue
        args=["-Machine"] if scope=="machine" else []
        if opts.channel!="local":
            args+=["-Sign",*opts.flags]
            name+="-Signed"
        ps("packaging/build.ps1",*args)
        stage = Path((ROOT / "dist/stage.txt").read_text().strip()).resolve()
        if stage.parent != ROOT / "dist" or not stage.name.startswith("Kivo-"):
            raise ValueError("Unexpected Windows test stage")
        # Both installer scopes use the same browser. Check sync once per
        # release, leaving the fast local restart-to-update path alone.
        sync_checks = SYNC_DELETION_TESTS if not assets and opts.channel != "local" else ()
        for test in ("gecko_baseline_test.py", "beta_gate_test.py", *sync_checks):
            subprocess.run(
                [sys.executable, "tests/" + test], cwd=ROOT, check=True,
                env={**os.environ, "KIVO_TEST_STAGE": str(stage)},
            )
        path=ROOT/"dist"/(name+".exe")
        for item in ([path] if opts.channel=="local" else pair(path,scope,opts.channel)):
            assets.append(Path(shutil.copy2(item,opts.folder)))
    return assets

def mac_script(notarize):
    """Run each test as a separate process in the logged-in Keychain session."""
    commands = [
        "#!/bin/zsh",
        "set -eo pipefail",
        'cd "$(dirname "$0")"',
        "umask 077",
        "trap 'echo failed > result' ZERR",
        "exec > >(tee build.log) 2>&1",
        "export PATH=/opt/homebrew/bin:$PATH",
        "python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else \"Python 3.10+ required\")'",
        "python3 mac_build.py --developer-id",
        *(f"python3 {name}" for name in BROWSER_TESTS),
        "python3 mac_update_test.py ~/Applications/Kivo.app",
    ]
    if notarize:
        commands.append("python3 mac_notary.py --submit")
    commands.append("echo complete > result")
    return "\n".join(commands) + "\n"


def mac(opts):
    # This host already has a verified, pinned ARM.app. Send source only.
    run(*SSH,"~/Developer/macdev/bin/macdev doctor")
    run(sys.executable,"packaging/mac_input.py")
    folder=opts.folder
    overlay=ROOT/"dist/kivo-mac.zip"
    remote=REMOTE+"/"+folder.name+".noindex"
    print("Mac workspace:",remote,flush=True)
    run(*SSH,"mkdir -m 700 "+remote)
    transfer=["scp","-B","-o","StrictHostKeyChecking=yes"]
    run(*transfer,overlay,"macdev:"+remote+"/input.zip")
    cd="set -e; cd "+remote+"; "
    run(*SSH,cd+"echo '"+digest(overlay)+"  input.zip' | shasum -a 256 -c -; unzip -q input.zip")
    config=["-Stage",folder,"-Sign","-MacArchive",*opts.flags]
    if opts.channel!="local":
        ps("packaging/update.ps1",*config)
        run(*transfer,folder/"update.conf","macdev:"+remote+"/update.conf")
    script = folder / "Build-Kivo.command"
    script.write_text(mac_script(opts.channel != "local"), encoding="utf8", newline="\n")
    run(*transfer,script,"macdev:"+remote+"/")
    run(*SSH,cd+'chmod 700 Build-Kivo.command; open -a Terminal "$PWD/Build-Kivo.command"')
    for _ in range(240):
        time.sleep(10)
        status=output(*SSH,cd+"if test -f result; then cat result; else echo running; fi")
        if status=="complete":break
        if status!="running":raise RuntimeError("Check Mac Terminal and "+remote+"/build.log")
    else:raise TimeoutError("Inspect existing submission in "+remote+" before retrying")
    if opts.channel=="local":
        print("Verified local app:",remote+"/Kivo.app")
        return []
    version=(folder/"update.conf").read_text().split("|")[3]
    archive="distribution/Kivo-"+version+"-arm64.zip"
    sha=output(*SSH,cd+"shasum -a 256 "+archive).split()[0]
    target=folder/"Kivo-macos-arm64.zip"
    run(*transfer,"macdev:"+remote+"/"+archive,target)
    if digest(target)!=sha:raise ValueError("Mac archive changed in transit")
    ps("packaging/update.ps1",*config,"-Installer",target)
    return pair(target,"macos-arm64",opts.channel)

# Variants may share an OS but use separate builders and publishers.
TARGETS={"windows":windows,"mac":mac}
GROUPS={"both":["mac","windows"],"macos":["mac"]}

def release_notes(tag):
    entries = json.loads((ROOT / "docs/updates.json").read_text(encoding="utf8"))
    source = (ROOT / "src/platform/KivoUpdate.sys.mjs").read_text(encoding="utf8")
    marker = re.search(
        r"""^export\s+const\s+installedRelease\s*=\s*["']([^"']+)["']""",
        source,
        re.MULTILINE,
    )
    if not entries or entries[0]["tag"] != tag or not marker or marker[1] != tag:
        raise ValueError("Match the release tag to installedRelease and the first entry in docs/updates.json")
    entry = entries[0]
    if not entry["title"] or not entry["changes"]:
        raise ValueError("Missing release notes")
    return format_notes(entry)


def format_notes(entry):
    parts=["## "+entry["title"]]
    for category,items in entry["changes"].items():
        if not isinstance(items,list) or not items or not all(isinstance(x,str) and x.strip() for x in items):
            raise ValueError("Expected a nonempty list of changes for "+category)
        parts.append("### "+category+"\n\n"+"\n".join("- "+item for item in items))
    return "\n\n".join(parts)



def publish(opts,assets,commit):
    tag=opts.channel+"-"+opts.version
    if output("git","rev-parse","HEAD")!=commit or output("git","status","--porcelain"):
        raise RuntimeError("Source changed during packaging")
    if output("gh","api","repos/"+REPO+"/commits/main","--jq",".sha")!=commit:
        raise RuntimeError("Push this exact commit to main first")
    run("node","packaging/verify_release.mjs",opts.channel,*assets)
    expected={p.name:"sha256:"+digest(p) for p in assets}
    if len(expected)!=len(assets) or not assets:raise ValueError("Invalid release asset list")
    gh=["gh","release"]
    flags=["--repo",REPO]
    title="Kivo "+opts.channel.title()+" "+opts.version
    run(*gh,"create",tag,*flags,"--target",commit,"--draft","--title",title,
        "--notes",release_notes(tag)+"\n\nPlatforms: "+", ".join(opts.targets),*(["--prerelease"] if opts.channel!="stable" else []))
    run(*gh,"upload",tag,*flags,*assets)
    rid=output(*gh,"view",tag,*flags,"--json","databaseId","--jq",".databaseId")
    release=json.loads(output("gh","api","repos/"+REPO+"/releases/"+rid))
    if (not release["draft"] or release["tag_name"]!=tag or release["target_commitish"]!=commit or
        release["prerelease"]!=(opts.channel!="stable") or
        any(a["state"]!="uploaded" for a in release["assets"]) or
        {a["name"]:a.get("digest") for a in release["assets"]}!=expected):
        raise RuntimeError("Draft verification failed. Inspect the draft before publishing.")
    print("Verified draft",release["html_url"])
    if opts.publish:
        run(*gh,"edit",tag,*flags,"--draft=false","--latest="+str(opts.channel=="stable").lower())

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--platform",type=str.lower,choices=[*TARGETS,*GROUPS],required=True)
    p.add_argument("--channel",type=str.lower,choices=["preview","beta","stable","local"],required=True)
    p.add_argument("--windows-scope",type=str.lower,choices=["user","machine","both"],default="both")
    p.add_argument("--version")
    p.add_argument("--plan",action="store_true")
    action=p.add_mutually_exclusive_group()
    action.add_argument("--draft",action="store_true")
    action.add_argument("--publish",action="store_true")
    opts=p.parse_args()
    upload=opts.draft or opts.publish
    if upload and (opts.channel=="local" or not re.fullmatch(r"[0-9]+(?:\.[0-9]+){0,3}",opts.version or "")):
        p.error("GitHub requires Preview, Beta or Stable and a numeric dotted version")
    opts.targets=GROUPS.get(opts.platform,[opts.platform])
    opts.flags={"preview":["-Preview"],"beta":["-Beta"]}.get(opts.channel,[])
    print(opts.channel,opts.targets,"scope",opts.windows_scope,"publish" if opts.publish else "draft" if upload else "build only")
    if opts.plan:return
    if upload:release_notes(opts.channel+"-"+opts.version)
    commit=output("git","rev-parse","HEAD")
    if opts.channel!="local" and output("git","status","--porcelain"):
        p.error("Commit the reviewed source before release packaging")
    if upload:
        if output("gh","api","repos/"+REPO+"/immutable-releases","--jq",".enabled")!="true":
            p.error("Confirm immutable releases are enabled before uploading")
        if output("gh","api","repos/"+REPO+"/commits/main","--jq",".sha")!=commit:
            p.error("Push the reviewed commit to main first")
        tags=output("gh","release","list","--repo",REPO,"--limit","100","--json","tagName")
        if any(t["tagName"]==opts.channel+"-"+opts.version for t in json.loads(tags)):
            p.error("Release already exists")
        if output("git","ls-remote","--tags","origin","refs/tags/"+opts.channel+"-"+opts.version):
            p.error("Release tag already exists")
    opts.folder=ROOT/"dist"/("release-"+commit[:10]+"-"+uuid.uuid4().hex[:10])
    opts.folder.mkdir(parents=True)
    print("Output:",opts.folder)
    run("node","tests/release_test.mjs")
    ps("build.ps1","-Fast")
    assets=[]
    for name in opts.targets:
        assets.extend(TARGETS[name](opts))
    if upload:publish(opts,assets,commit)
    else:
        for path in assets:print(path)

if __name__=="__main__":main()
