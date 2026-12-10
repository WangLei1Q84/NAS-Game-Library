"""Package a complete deployment, or publishable GitHub resource packages."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tarfile

ROOT = Path(__file__).resolve().parent.parent


def sha256(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def files_under(names):
    for name in names:
        entry = ROOT / name
        for file in sorted(entry.rglob('*')) if entry.is_dir() else [entry]:
            if not file.is_file() or '__pycache__' in file.parts or file.name.endswith(('.download', '.part')):
                continue
            yield file


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('--github-assets', action='store_true')
    parser.add_argument('--repository', help='GitHub owner/repository for resource URLs')
    parser.add_argument('--tag', default='v2.0.0')
    args = parser.parse_args()
    if args.github_assets:
        if not args.repository:
            parser.error('--repository is required with --github-assets')
        args.output.mkdir(parents=True, exist_ok=True)
        packages = []
        runtime = args.output / 'game-runtime.tar.gz'
        entries = []
        with tarfile.open(runtime, 'w:gz', compresslevel=3) as archive:
            for file in files_under(['assets', 'games', 'web/covers']):
                if file.name == 'resources.tar.gz':
                    continue
                relative = file.relative_to(ROOT).as_posix()
                entries.append({'path': relative, 'size': file.stat().st_size, 'sha256': sha256(file)})
                archive.add(file, arcname=relative, recursive=False)
        packages.append({'name': runtime.name, 'size': runtime.stat().st_size,
                         'sha256': sha256(runtime), 'extract': True, 'files': entries})
        print(runtime.name, runtime.stat().st_size, 'bytes;', len(entries), 'files', flush=True)
        for game in ['celeste', 'terraria']:
            file = ROOT / 'games' / game / 'resources.tar.gz'
            destination = args.output / (game + '-resources.tar.gz')
            if destination.exists():
                destination.unlink()
            try:
                os.link(file, destination)
            except OSError:
                shutil.copy2(file, destination)
            digest = sha256(file)
            packages.append({'name': destination.name, 'size': file.stat().st_size,
                             'sha256': digest, 'extract': False,
                             'files': [{'path': file.relative_to(ROOT).as_posix(),
                                        'size': file.stat().st_size, 'sha256': digest}]})
            print(destination.name, file.stat().st_size, 'bytes', flush=True)
        for package in packages:
            if package['size'] >= 2 * 1024 ** 3:
                raise ValueError('GitHub Release assets must each be smaller than 2 GiB')
            package['url'] = f"https://github.com/{args.repository}/releases/download/{args.tag}/{package['name']}"
        manifest = {'schema': 1, 'release': args.tag, 'packages': packages}
        (ROOT / 'resources.lock.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        (args.output / 'SHA256SUMS').write_text(''.join(p['sha256'] + '  ' + p['name'] + '\n' for p in packages), encoding='utf-8')
        return

    args.output.parent.mkdir(parents=True, exist_ok=True)
    names = ['Dockerfile', '.dockerignore', '.gitignore', '.env.example', 'docker-compose.yml',
             'docker-compose.bind.yml', 'docker-compose.nas.yml', 'catalog.json', 'package.json',
             'server.mjs', 'README.md', 'DEPLOYMENT.md', 'NOTICE.md', 'DISCLAIMER.md',
             'resources.lock.json', 'assets', 'src', 'web', 'games', 'scripts', 'test']
    with tarfile.open(args.output, 'w:gz', compresslevel=3) as archive:
        for file in files_under(names):
            archive.add(file, arcname=file.relative_to(ROOT).as_posix(), recursive=False)
    digest = sha256(args.output)
    args.output.with_suffix(args.output.suffix + '.sha256').write_text(digest + '  ' + args.output.name + '\n', encoding='utf-8')
    print(args.output.name, args.output.stat().st_size, 'bytes; SHA256', digest)


if __name__ == '__main__':
    main()
