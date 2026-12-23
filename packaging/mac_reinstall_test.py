"""Round-trip a signed Mac build through a local ZIP and a disposable Applications directory."""
import argparse
from pathlib import Path
from subprocess import check_call, run
import tempfile

import mac_sign
import mac_stage
from storage_test import browser, demo, wait


def rehearse(notarized=False, recover_from=None):
    if Path.cwd() != demo.ROOT or not demo.ROOT.name.endswith(".noindex"):
        raise ValueError("Run inside a dedicated Mac test build directory")
    source = demo.ROOT / "Kivo.app"
    team = mac_sign.signed_team(source)
    if not team:
        raise ValueError("Expected a Developer ID build")
    mac_sign.verify(source, team)
    if recover_from:
        recover_from = recover_from.resolve(strict=True)
        mac_sign.verify(recover_from, team)
        if not notarized or mac_stage.stamp(recover_from) >= mac_stage.stamp(source):
            raise ValueError("Recovery requires an earlier build and a notarized replacement")
        def channel(app):
            return (app / "Contents/Resources/update.conf").read_text().split("|")[:3]
        if channel(recover_from) != channel(source):
            raise ValueError("Recovery channel mismatch")
    demo.SITES = []
    demo.PREFS += 'user_pref("cardbrowser.firstFlight.v1", true);\n'
    with tempfile.TemporaryDirectory(dir=demo.ROOT) as folder:
        root = Path(folder)
        archive = root / "Kivo.zip"
        apps = root / "Applications"
        apps.mkdir()
        app = apps / "Kivo.app"
        profile = root / "test-profile"
        if notarized:
            archive = demo.ROOT / "distribution" / f"Kivo-{mac_stage.stamp(source)}-arm64.zip"
        else:
            check_call(["ditto", "-c", "-k", "--keepParent", source, archive])
        demo.EXE = app / "Contents/MacOS/Kivo"
        for first in (True, False):
            previous = first and recover_from
            if previous:
                check_call(["ditto", recover_from, app])
            else:
                check_call(["ditto", "-x", "-k", archive, apps])
            mac_sign.verify(app, team)
            assert mac_stage.stamp(app) == mac_stage.stamp(recover_from if previous else source)
            if notarized:
                check_call(["xcrun", "stapler", "validate", app])
                check_call(["spctl", "--assess", "--type", "execute", app])
            try:
                with browser(profile, urls=[]) as js:
                    wait(js, "!document.getElementById('kivo-startup')")
                    if first:
                        js("m.activeSpace().name='Recovery fixture'; m.save()")
                    else:
                        assert js("return m.activeSpace().name") == "Recovery fixture"
            finally:
                tool = Path("/System/Library/Frameworks/CoreServices.framework/Frameworks/"
                            "LaunchServices.framework/Support/lsregister")
                run([tool, "-u", app], check=False)
                mac_stage.restore_registration()
            if first:
                if recover_from:
                    # Damage only our disposable copy, then set it aside for
                    # replacement. Never run code from the broken bundle.
                    (app / "Contents/MacOS/Kivo").rename(root / "Removed-executable")
                    assert not demo.EXE.exists()
                app.rename(root / "Removed.app")
                assert (profile / "prefs.js").is_file()
        if recover_from:
            print("PASS workspace recovery with higher build", mac_stage.stamp(recover_from), mac_stage.stamp(source))
        else:
            print("PASS signed ZIP extraction, first launch, app removal and workspace recovery on reinstall")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--notarized", action="store_true", help="Use the final stapled distribution ZIP")
    parser.add_argument("--recover-from", type=Path, help="Earlier stapled app to copy for a higher-build repair")
    rehearse(**vars(parser.parse_args()))
