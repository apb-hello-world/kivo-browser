from pathlib import Path
import atexit
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
# The Mac input archive places the harness beside the app.
if ROOT.name == "tests" and (ROOT.parent / "build.ps1").is_file():
    ROOT = ROOT.parent
EXE = ROOT / (
    "Kivo.app/Contents/MacOS/Kivo"
    if sys.platform == "darwin"
    else "firefox/obj-fly/dist/bin/firefox.exe"
)


def use_staged_runtime():
    """Opt in to testing a packaged Windows runtime instead of the dev build."""
    global EXE
    stage = os.getenv("KIVO_TEST_STAGE")
    if stage and sys.platform == "win32":
        EXE = Path(stage) / "runtime/Kivo.exe"
        os.environ["XUL_APP_FILE"] = str(EXE.parent / "browser/application.ini")


SITES = [
    "https://www.mozilla.org/", "https://developer.mozilla.org/en-US/",
    "https://www.wikipedia.org/", "https://www.w3.org/",
    "https://www.sqlite.org/", "https://www.rust-lang.org/",
    "https://www.python.org/", "https://nodejs.org/",
    "https://www.nasa.gov/", "https://www.openstreetmap.org/",
    "https://www.gnu.org/", "https://www.kernel.org/",
]
TEST_BETA_GATE=False
PREFS = """
user_pref("cardbrowser.flyMode", true);
user_pref("ui.key.menuAccessKeyFocuses", false);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.startup.firstrunSkipsHomepage", true);
user_pref("browser.startup.page", 3);

user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.tabs.hoverPreview.showThumbnails", true);
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
user_pref("browser.sessionstore.resume_from_crash", false);
"""

def restore_link_handler():
    if sys.platform == "darwin" and ROOT.name.endswith(".noindex"):
        from mac_stage import restore_registration
        restore_registration(EXE)


def launch(profile, testing=False, desktop=False, *, purge=True, urls=None):
    if testing and sys.platform == "darwin":
        atexit.unregister(restore_link_handler)
        atexit.register(restore_link_handler)
    profile.mkdir(exist_ok=True)
    seed = urls is None and not (profile / "prefs.js").exists()
    prefs = PREFS + 'user_pref("cardbrowser.seedDemo", '+str(seed).lower()+');\n'
    # Frontend-only builds can reuse the same Firefox build ID.
    args = [str(EXE), "-no-remote", "-profile", str(profile)]
    if purge:
        args.append("-purgecaches")
    if testing:
        if not TEST_BETA_GATE:
            prefs += 'user_pref("cardbrowser.beta.activated", true);\n'
        prefs += 'user_pref("marionette.port", 0);\n'
        if not desktop:
            args.append("-headless")
        args.append("-marionette")
    (profile / "user.js").write_text(prefs, encoding="utf8")
    for site in urls if urls is not None else SITES if seed else []:
        args += ["-url", site]
    return subprocess.Popen(args, cwd=EXE.parent, env=dict(os.environ, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS="1") if testing else None)

if __name__ == "__main__":
    launch(ROOT / "flows-profile")

