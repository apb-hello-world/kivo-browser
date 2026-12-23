"""Prepare offline Windows Sandbox install tests. Never execute a host installer."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
SETUPS = {"user": "KivoSetup-Signed.exe", "machine": "KivoSetup-AllUsers-Signed.exe"}


def verify_and_copy(packages, payload, channel):
    powershell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    # Windows PowerShell 5 must load its own security module even when
    # this generator was invoked from PowerShell 7.
    environment = {k: v for k, v in os.environ.items() if k.lower() != "psmodulepath"}
    payload.mkdir()
    files = []
    for name in SETUPS.values():
        for item in (name, name + ".manifest"):
            files.append(shutil.copyfile(packages / item, payload / item))
    subprocess.run(["node", ROOT / "packaging/verify_release.mjs", channel, *files], check=True)
    # Verify signatures on the host. The offline guest may lack intermediate
    # certificates. Pin the exact verified bytes again inside the guest.
    manifests = {}
    for scope, name in SETUPS.items():
        subprocess.run([
            powershell, "-NoProfile", "-NonInteractive", "-Command",
            "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath './" + name + "'; "
            "if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate){exit 1}",
        ], cwd=payload, env=environment, check=True)
        manifests[scope] = (payload / (name + ".manifest")).read_text("ascii").split("|")
    return manifests


def prepare(packages, channel, upgrade_from=None):
    folder = Path(tempfile.mkdtemp(prefix="install-check-", dir=ROOT / "dist"))
    payload = folder / "input"
    current = verify_and_copy(packages, payload, channel)
    previous = None
    if upgrade_from:
        previous = verify_and_copy(upgrade_from, payload / "previous", channel)
        if any(previous[s][3] >= current[s][3] for s in SETUPS):
            raise ValueError("Both upgrade sources must be earlier builds on the same channel")
    shutil.copyfile(Path(__file__).with_name("windows_guest.ps1"), payload / "check.ps1")
    for scope in SETUPS:
        digest = current[scope][5]
        results = folder / scope
        results.mkdir()
        config = ET.Element("Configuration")
        for option in ("Networking", "ClipboardRedirection", "AudioInput", "VideoInput", "PrinterRedirection"):
            ET.SubElement(config, option).text = "Disable"
        mappings = ET.SubElement(config, "MappedFolders")
        for host, guest, readonly in [(payload, "KivoInput", "true"), (results, "KivoResult", "false")]:
            mapping = ET.SubElement(mappings, "MappedFolder")
            ET.SubElement(mapping, "HostFolder").text = str(host)
            ET.SubElement(mapping, "SandboxFolder").text = "C:\\" + guest
            ET.SubElement(mapping, "ReadOnly").text = readonly
        command = (
            r"powershell.exe -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned "
            rf"-File C:\KivoInput\check.ps1 -Scope {scope} -Expected {digest}"
        )
        if previous:
            command += f" -Previous {previous[scope][5]}"
        ET.SubElement(ET.SubElement(config, "LogonCommand"), "Command").text = command
        ET.indent(config)
        ET.ElementTree(config).write(folder / (scope + ".wsb"), encoding="utf-8")
    return folder


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packages", type=Path, help="Directory holding both signed installer pairs")
    parser.add_argument("--upgrade-from", type=Path, help="Earlier signed installer pairs for update and retry")
    parser.add_argument("--channel", choices=["beta", "preview", "stable"], default="beta")
    args = parser.parse_args()
    print(prepare(args.packages.resolve(strict=True), args.channel, args.upgrade_from))
