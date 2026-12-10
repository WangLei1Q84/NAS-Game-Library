"""Package local game data for the browser's first-run installation."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import tarfile


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('game', choices=['celeste', 'terraria'])
    parser.add_argument('source', type=Path)
    parser.add_argument('--version', help='Override the packaged game version')
    args = parser.parse_args()
    source = args.source.resolve()
    version = args.version or {'celeste': '1.4.0.0', 'terraria': '1.4.4.9'}[args.game]
    destination = Path(__file__).resolve().parents[1] / 'games' / args.game
    destination.mkdir(parents=True, exist_ok=True)
    archive = destination / 'resources.tar.gz'
    temporary = archive.with_suffix('.gz.part')
    counts = {'files': 0, 'bytes': 0}

    def normalize(info):
        if not (info.isfile() or info.isdir()):
            raise ValueError('Only regular game files and directories are supported')
        info.uid = info.gid = info.mtime = 0
        info.uname = info.gname = ''
        info.mode = 0o755 if info.isdir() else 0o644
        if info.isfile():
            counts['files'] += 1
            counts['bytes'] += info.size
        return info

    with temporary.open('wb') as output:
        with gzip.GzipFile(filename='', mode='wb', fileobj=output, compresslevel=1, mtime=0) as compressed:
            with tarfile.open(fileobj=compressed, mode='w|', format=tarfile.USTAR_FORMAT) as package:
                if args.game == 'celeste':
                    package.add(source / 'Celeste.exe', arcname='Celeste.exe', filter=normalize)
                package.add(source / 'Content', arcname='Content', filter=normalize)
    temporary.replace(archive)
    with archive.open('rb') as packaged:
        digest = hashlib.file_digest(packaged, 'sha256').hexdigest()
    manifest = {'schema': 1, 'version': version, 'archive': archive.name,
                **counts, 'compressedBytes': archive.stat().st_size, 'sha256': digest}
    (destination / 'resources.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(args.game, json.dumps(manifest), flush=True)


if __name__ == '__main__':
    main()
