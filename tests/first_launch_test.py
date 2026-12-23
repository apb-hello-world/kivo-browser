"""Run previous build -> upgrade -> normal restart in one disposable profile."""
import argparse
import configparser
import hashlib
import json
import os
import tempfile
import time
from pathlib import Path
from storage_test import browser, demo, wait

OP = "{d634138d-c276-4fc8-924b-40a0ea21d284}"
STATE = """
const builtin=WebExtensionPolicy.getByID("webcompat@mozilla.org");
const p=WebExtensionPolicy.getByID(window.testAddon), e=p?.extension;
const api=p && gUnifiedExtensions.browserActionFor(p);
const tabs=m.rows().flatMap(r=>r.tabs);
const background=Array.from(e?.views||[]).find(v=>v.isBackgroundContext);
const paths=background?.apiCan?.apiPaths;
return {builtin:builtin?.extension?.backgroundState,
  restored:new Set(tabs.map(t=>t.linkedBrowser.currentURI.spec)
    .filter(url=>url.startsWith("https://example.invalid/"))).size,
  build:Services.appinfo.appBuildID,previous:Services.appinfo.lastAppBuildID,
  background:e?.backgroundState,reason:e?.startupReason,bridge:e?.kivoBridgePhase,
  menus:!!paths?.has("menusInternal.create"),query:!!paths?.has("tabs.query"),
  initialized:!!paths?.has("windows.getCurrent") && !!paths?.has("tabs.query"),
  pending:e?.kivoStartupSteps?.filter(s=>s.status==="waiting"||s.status==="rejected"),
  popup:!!api?.action?.getPopupUrl(gBrowser.selectedTab),
  errors:Services.console.getMessageArray().filter(x=>x.errorMessage?.includes('KivoStartupEvent-')).length,
  cards:tabs.length,workspace:m.activeSpace().name,
  saved:Services.prefs.getIntPref('cardbrowser.snapshotCount',0)};
"""

def verify_install(stage, installed):
    def digest(path):
        h = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                h.update(block)
        return h.digest()

    count = 0
    for source in stage.rglob("*"):
        if source.is_file():
            name = source.relative_to(stage)
            if digest(source) != digest(installed / name):
                raise RuntimeError(f"Installed file differs from package: {name}")
            count += 1
    if not (stage / "runtime/Kivo.exe").is_file():
        raise RuntimeError("Missing staged runtime")
    print(f"Verified {count} installed files", flush=True)


def select_runtime(root):
    demo.EXE = root.resolve() / "runtime/Kivo.exe"
    os.environ["XUL_APP_FILE"] = str(demo.EXE.parent / "browser/application.ini")


def smoke(root, profile):
    # Exercise the newly installed runtime once before opening a restored profile.
    # Never launch the user's browser, load XPIs, or share this profile with the test.
    select_runtime(root)
    demo.SITES = []
    with browser(profile, purge=False) as js:
        wait(js, "!document.getElementById('kivo-startup')")
        print("Clean startup", js("return Services.appinfo.appBuildID"), flush=True)


def launch(root, profile, label, packages, initialization_only=False):
    select_runtime(root)
    start = time.monotonic()
    with browser(profile, purge=False) as js:
        js("window.testAddon=" + json.dumps(OP))
        if label == "seed":
            for package in packages:
                js.call("Addon:Install", path=str(package.resolve()), temporary=False)
            js("""CustomizableUI.addWidgetToArea(
                '_d634138d-c276-4fc8-924b-40a0ea21d284_-browser-action','nav-bar');
                Services.prefs.setIntPref('cardbrowser.snapshotCount',7);
                m.activeSpace().name='Upgrade fixture';m.save()""")
            time.sleep(2)
        deadline = time.monotonic() + 15
        while True:
            state = js(STATE)
            ready = state["builtin"] == "running" and state["restored"] == len(demo.SITES)
            extension_ready = state["initialized" if initialization_only else "popup"]
            if (ready and (extension_ready or not packages or label == "seed")) or time.monotonic() >= deadline:
                break
            time.sleep(.15)
        if packages and label != "seed" and not initialization_only and state["popup"]:
            wait(js, "!document.getElementById('kivo-startup')")
            js("""const button=document.querySelector('.webextension-browser-action[data-extensionid="'+window.testAddon+'"]');
                 const r=button.getBoundingClientRect();
                 for(const type of ['mousemove','mousedown','mouseup']){
                   window.synthesizeMouseEvent(type,r.x+r.width/2,r.y+r.height/2,
                     {button:0,clickCount:1},{isDOMEventSynthesized:true});
                 }""")
            for _ in range(50):
                state["opened"] = js("""return Array.from(WebExtensionPolicy.getByID(window.testAddon).extension.views)
                    .some(v=>v.viewType==='popup')""")
                if state["opened"]:
                    break
                time.sleep(.1)
        print(label, round(time.monotonic()-start,2), state, flush=True)
        return state

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--xpi", action="append", type=Path, default=[])
    parser.add_argument("--verify-stage", type=Path,
                        help="Compare installed files to this staging directory before launch")
    parser.add_argument("--warmup", action="store_true",
                        help="Run the installed runtime in a blank profile before the upgrade test")
    parser.add_argument("--initialization-only", action="store_true",
                        help="Check 1Password startup without requiring desktop trust for the stage path")
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Tests require Python assertions")
    if args.verify_stage:
        verify_install(args.verify_stage, args.candidate)
    for root in [args.previous, args.candidate]:
        ini = configparser.ConfigParser(interpolation=None)
        ini.read(root / "runtime/browser/application.ini", encoding="utf8")
        if ini["App"]["Name"] != "Kivo":
            raise ValueError("Expected a packaged Kivo build")
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
        if args.warmup:
            smoke(args.candidate, Path(tmp) / "smoke")
        demo.SITES = ["https://example.invalid/"+str(i) for i in range(19)]
        profile = Path(tmp) / "test"
        seed = launch(args.previous, profile, "seed", args.xpi)
        first = launch(args.candidate, profile, "upgrade", args.xpi, args.initialization_only)
        warm = launch(args.candidate, profile, "restart", args.xpi, args.initialization_only)
        config = args.candidate / "update.conf"
        if config.exists():
            expected = config.read_text(encoding="ascii").split("|")[3]
            assert first["build"] == expected, "Gecko must invalidate cached scripts for this Kivo package"
        if first["build"] == seed["build"]:
            print("WARNING: Same build ID. Restart coverage only, no build-change scan.")
        assert first["previous"] == seed["build"]
        assert warm["previous"] == warm["build"] == first["build"]
        for state in [first, warm]:
            assert state["workspace"] == "Upgrade fixture" and state["saved"] == 7
            assert state["builtin"] == "running" and state["restored"] == 19, state
            if args.xpi:
                assert state["reason"] == "APP_STARTUP" and state["background"] == "running", state
                assert state.get("initialized" if args.initialization_only else "opened"), state

if __name__ == "__main__":
    main()
