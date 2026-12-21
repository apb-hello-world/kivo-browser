"""Submit a signed Mac build to Apple, or resume its existing submission."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from subprocess import check_call,check_output
import tempfile
import mac_sign

def digest(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(1024*1024),b""):
            h.update(chunk)
    return h.hexdigest()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--submit",action="store_true",help="Allow uploading this build to Apple")
    args=parser.parse_args()
    os.umask(0o077)
    dist=Path("distribution")
    dist.mkdir(exist_ok=True)
    app=dist/"Kivo.app"
    archive=dist/"submission.zip"
    record=dist/"submission.json"
    source=Path("Kivo.app")
    team=mac_sign.signed_team(source)
    if not team:raise ValueError("Developer ID required")
    mac_sign.verify(source,team)
    version=(source/"Contents/Resources/kivo-build").read_text()
    if not (version.isdecimal() and len(version)==14):raise ValueError("Invalid version")
    if not app.exists():check_call(["ditto",source,app])
    mac_sign.verify(app,team)
    if (app/"Contents/Resources/kivo-build").read_text()!=version:raise ValueError("Wrong build")
    if not archive.exists():check_call(["ditto","-c","-k","--keepParent",app,archive])
    auth=["--keychain-profile","Kivo-Notary"]
    def request(*cmd):
        return json.loads(check_output(["xcrun","notarytool",*cmd,*auth,"--output-format","json"]))
    sha=digest(archive)
    if not record.exists():
        if not args.submit:raise ValueError("Use --submit to authorize a new submission")
        print("Submitting",version,sha)
        result=request("submit",archive,"--no-wait")
        record.write_text(json.dumps({"id":result["id"],"sha256":sha}))
    saved=json.loads(record.read_text())
    if saved["sha256"]!=sha:raise ValueError("Submission archive changed")
    uid=saved["id"]
    print("Apple submission",uid)
    status=request("info",uid)["status"]
    print(status)
    if status=="In Progress":
        check_call(["xcrun","notarytool","wait",uid,*auth,"--timeout","30m"])
        status=request("info",uid)["status"]
    log=dist/"notary-log.json"
    if not log.exists():check_call(["xcrun","notarytool","log",uid,log,*auth])
    report=json.loads(log.read_text())
    print("Apple result",status,"issues",len(report.get("issues") or []))
    if status!="Accepted" or report["status"]!="Accepted" or report["sha256"].lower()!=sha:
        raise ValueError("Check Apple notarization log")
    check_call(["xcrun","stapler","staple",app])
    def verify(target):
        mac_sign.verify(target,team)
        check_call(["xcrun","stapler","validate",target])
        check_call(["spctl","--assess","--type","execute","--verbose=2",target])
    verify(app)
    final=dist/f"Kivo-{version}-arm64.zip"
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        candidate=Path(tmp)/final.name
        check_call(["ditto","-c","-k","--keepParent",app,candidate])
        check_call(["ditto","-x","-k",candidate,tmp])
        verify(Path(tmp)/"Kivo.app")
        candidate.replace(final)
    print("Verified",final,digest(final))

if __name__=="__main__":main()
