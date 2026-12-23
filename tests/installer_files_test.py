"""Exercise NSIS file swaps without registering, launching or replacing a real browser."""
from pathlib import Path
import argparse
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
COMPILER = ROOT / "dist/nsis-3.13/makensis.exe"
FILES = ("Kivo.exe", "runtime/Kivo.exe", "update.conf")


# Keep these aligned with CheckKivoSwap in install_files.nsh.
PHASES = {
    10: "open destination", 11: "reserve incoming name", 12: "release temporary file",
    13: "create incoming directory", 14: "open incoming directory", 15: "extract files",
    16: "leave incoming directory", 17: "save previous runtime", 18: "save previous launcher",
    19: "save previous configuration", 20: "activate runtime", 21: "activate configuration",
    22: "activate launcher", 23: "previous runtime still present",
}


def replace_files(root, expected=0):
    result = subprocess.run([root / "rehearse.exe"], cwd=root, timeout=180)
    if result.returncode != expected:
        phase = PHASES.get(result.returncode, "unknown")
        raise AssertionError(f"NSIS returned {result.returncode} ({phase}), expected {expected}")


def compile_files(root, target, payload):
    script = root / "rehearse.nsi"
    # Fix the target even if a command-line installation directory is supplied.
    script.write_text(r'''
Unicode true
RequestExecutionLevel user
Name "Kivo file rehearsal"
OutFile "rehearse.exe"
SetCompress off
SilentInstall silent
SilentUnInstall silent
!define KIVO_SWAP_DIAGNOSTICS
!include "install_files.nsh"
Section
  StrCpy $INSTDIR "${DEST}"
  !insertmacro InstallKivoFiles
SectionEnd
Section "Uninstall"
  StrCpy $INSTDIR "${DEST}"
  !insertmacro RemoveKivoFiles
SectionEnd
''', encoding="utf-8-sig")
    subprocess.run([COMPILER, "/V2", f"/DDEST={target}", f"/DSTAGE={payload}",
                    f"/X!addincludedir \"{ROOT / 'packaging'}\"", script],
                   cwd=root, check=True, timeout=180)


def exercise(root, stage):
    target = root / "mock-install"
    payload = root / "payload"
    payload.with_suffix(".nsh").write_text(r'''
  Delete "$INSTDIR\runtime\Kivo.exe"
  RMDir "$INSTDIR\runtime"
  Delete "$INSTDIR\Kivo.exe"
''')

    def install(version, missing=None):
        for name in FILES:
            file = payload / name
            file.parent.mkdir(exist_ok=True, parents=True)
            if name == missing:
                file.unlink()
            else:
                file.write_text(version)
        compile_files(root, target, payload)
        replace_files(root, {"update.conf": 21, "Kivo.exe": 22, None: 0}[missing])
        for name in FILES:
            assert (target / name).read_text() == ("previous" if missing else version), name

    install("previous")
    saved = target / "unrelated.txt"
    saved.write_text("preserve")
    original = set(target.iterdir())
    for missing in ("update.conf", "Kivo.exe"):
        install("incomplete", missing)
        assert original == set(target.iterdir()), "Interrupted update left staging files"
    # A busy destination must survive a failed activation. Removing the
    # obstacle during the next attempt must allow that same attempt to finish.
    runtime = target / "runtime"
    (runtime / "Kivo.exe").unlink()
    marker = runtime / "busy"
    marker.write_text("preserve")
    compile_files(root, target, payload)
    replace_files(root, 20)
    assert marker.read_text() == "preserve" and set(target.iterdir()) == original
    assert all((target / name).read_text() == "previous" for name in ("Kivo.exe", "update.conf"))
    for name in FILES:
        (payload / name).write_text("replacement")
    compile_files(root, target, payload)
    with subprocess.Popen([root / "rehearse.exe"], cwd=root) as proc:
        deadline = time.monotonic() + 15
        while not (target / "previous-update.conf").exists():
            if proc.poll() is not None or time.monotonic() > deadline:
                raise AssertionError("Did not reach runtime activation")
            time.sleep(.02)
        time.sleep(.2)
        marker.unlink()
        runtime.rmdir()
        result = proc.wait(timeout=10)
        assert result == 0, result
    assert (target / "Kivo.exe").read_text() == "replacement"
    install("replacement")
    if stage:
        from first_launch_test import verify_install
        stage = stage.resolve()
        if stage.parent != ROOT / "dist" or not stage.name.startswith("Kivo-"):
            raise ValueError("Expected a local build stage inside dist")
        compile_files(root, target, stage)
        replace_files(root)
        verify_install(stage, target)
    subprocess.run([target / "Uninstall.exe", "/S"], cwd=root, check=True, timeout=45)
    # NSIS uninstalls itself from a temporary copy.
    for _ in range(300):
        if set(target.iterdir()) == {saved}:
            break
        time.sleep(.1)
    assert set(target.iterdir()) == {saved} and saved.read_text() == "preserve"
    print("PASS NSIS fresh files, failed replacements, busy destination, recovery, retry and selective uninstall")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, help="Also replace the fixture with a trusted runtime and compare all files")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=ROOT / "dist") as temp:
        exercise(Path(temp).resolve(), args.stage)
