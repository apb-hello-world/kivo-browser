"""Map the current user's Kivo profile to Program Files before first launch."""
import argparse
import ctypes
import io
import os
from pathlib import Path

import migrate


def install_id(runtime):
    helper = Path(__file__).resolve().parents[1] / 'dist/build/profile-id.dll'
    if not helper.is_file():
        raise SystemExit('Run packaging\\compile.cmd profile-id first.')
    city = ctypes.CDLL(str(helper)).CityHash64
    city.argtypes = [ctypes.c_char_p, ctypes.c_size_t]
    city.restype = ctypes.c_uint64
    raw = str(runtime.resolve()).encode('utf-16le')
    return f'{city(raw, len(raw)):X}'


def prepare(root, source, target):
    old = {name: (root/name).read_bytes() for name in migrate.files}
    profiles, installs = [migrate.read_ini(root/name) for name in migrate.files]
    before, after = install_id(source), install_id(target)
    if before not in installs or 'Install'+before not in profiles:
        raise SystemExit('Existing per-user installation not found.')
    current = installs[before]['Default']
    if not current or profiles['Install'+before]['Default'] != current:
        raise SystemExit('The two profile indexes disagree.')
    if after in installs or 'Install'+after in profiles:
        raise SystemExit('Program Files already has a profile mapping. Nothing changed.')
    folder = (root/current).resolve()
    if not folder.is_relative_to((root/'Profiles').resolve()) or not (folder/'prefs.js').is_file():
        raise SystemExit('Expected a local Kivo profile.')
    new = {}
    for name, data, prefix in zip(migrate.files, (profiles, installs), ('Install', '')):
        data[prefix+after] = dict(data[prefix+before])
        buf = io.StringIO()
        data.write(buf, space_around_delimiters=False)
        new[name] = buf.getvalue().encode()
    return old, new


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true')
    mode.add_argument('--rollback', action='store_true')
    args = parser.parse_args()
    root = migrate.root
    backup = root/'BeforeMachineInstall'
    target = Path(os.environ['ProgramFiles'])/'Kivo/runtime'
    if args.rollback:
        old = {n: (backup/('after-'+n)).read_bytes() for n in migrate.files}
        new = {n: (backup/n).read_bytes() for n in migrate.files}
    else:
        old, new = prepare(root, migrate.runtime, target)
        if not args.apply:
            print('Per-user profile found. Program Files mapping available. No changes made.')
            return
        if not (target/'Kivo.exe').is_file():
            raise SystemExit('Install the all-users build first. Keep Kivo closed.')
    migrate.check_closed()
    if args.apply:
        backup.mkdir()
        for name in migrate.files:
            (backup/name).write_bytes(old[name])
            (backup/('after-'+name)).write_bytes(new[name])
    migrate.update_index(old, new)
    print('Updated profile indexes. Profile contents remain in place.')


if __name__ == '__main__':
    main()
