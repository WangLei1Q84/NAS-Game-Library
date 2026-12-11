"""Download pinned browser game builds and covers. Python 3; no extra packages."""

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CATALOG = json.loads((ROOT / 'catalog.json').read_text(encoding='utf-8'))


def api(endpoint):
    gh = shutil.which('gh')
    if gh:
        result = subprocess.run([gh, 'api', endpoint], capture_output=True, timeout=75, encoding='utf-8')
        if result.returncode == 0:
            return json.loads(result.stdout)
    request = urllib.request.Request('https://api.github.com/' + endpoint, headers={'User-Agent': 'NAS-Game-Library'})
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.load(response)


def download(url, target, expected=None):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and (expected is None or target.stat().st_size == expected):
        return
    temporary = target.with_name(target.name + '.download')
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'NAS-Game-Library'})
            with urllib.request.urlopen(request, timeout=90) as response, temporary.open('wb') as output:
                shutil.copyfileobj(response, output, 1024 * 1024)
            if expected is not None and temporary.stat().st_size != expected:
                raise ValueError('Download size mismatch: ' + target.name)
            temporary.replace(target)
            return
        except Exception:
            if attempt == 4:
                raise
            time.sleep(min(2 ** attempt, 8))


def safe_target(directory, name):
    target = (directory / name).resolve()
    if not target.is_relative_to(directory.resolve()):
        raise ValueError('Archive path outside game directory')
    return target


def prepare(game, destination):
    """Small, repeatable hosting adapters; keep the upstream runtime intact."""
    for page in destination.rglob('*.html'):
        text = page.read_text(encoding='utf-8')
        text = re.sub(r'<script\b[^>]*src="https://a\.r58playz\.dev/[^>]*></script>', '', text)
        if game['engine'] == 'unity':
            text = re.sub(r'(\.then\(\(unityInstance\)\s*=>\s*\{)(?!\s*window\.NAS_UNITY)', r'\1 window.NAS_UNITY = unityInstance;', text)
        if game['id'] == '20-minutes' and page.name == 'index.html':
            if '/src/20minutes-loader.js' not in text:
                text = text.replace('</head>', '    <script src="/src/20minutes-loader.js"></script>\n  </head>')
                start = text.index('    async function mergeFiles(')
                end = text.index('    function getParts(', start)
                text = text[:start] + '''    async function mergeFiles(parts, key) {
      return NAS20.merge(parts, key, fetchWithProgress);
    }

''' + text[end:]
            text = text.replace('<html lang="en-us">', '<html lang="zh-CN">')
            text = text.replace('const response = await fetch(url);\n      const reader', "const response = await fetch(url);\n      if (!response.ok) throw new Error('无法加载游戏资源：' + url);\n      const reader")
            text = re.sub(r"let mbTotal = '[\d.]+';", "let mbTotal = '57.32';", text)
            text = text.replace('LOADING...', '正在加载…')
            if '游戏启动失败：' not in text:
                text = text.replace('    })();', "    })().catch(error => { console.error(error); loadingText.textContent = '游戏启动失败：' + error.message; });")
        if game['id'] == 'cloverpit' and page.name == 'index.html' and 'function showLaunchError' not in text:
            # The pinned upstream entry never invokes its loader and leaves an opaque loading overlay.
            text = text.replace('var loadingText = document.querySelector("#loading-text");', '''var loadingText = document.querySelector("#loading-text");
    function showLaunchError(error) {
      console.error(error);
      loadingText.textContent = '游戏启动失败：' + (error?.message || error);
    }''')
            text = text.replace('const response = await fetch(url);', "const response = await fetch(url);\n      if (!response.ok) throw new Error('无法加载游戏资源：' + url);")
            text = text.replace('function unityShowBanner(msg, type) {\n      }', "function unityShowBanner(msg, type) {\n        if (type === 'error') showLaunchError(msg);\n      }")
            text = text.replace('loadingBar.style.display = "none";', 'loadingBar.style.display = "none";\n          loadingText.remove();\n          canvas.focus();')
            text = text.replace('}).catch((message) => {\n        });', '}).catch(showLaunchError);')
            text = text.replace('    });\n      document.body.appendChild(script);', "      script.onerror = () => showLaunchError('无法加载游戏启动程序');\n      document.body.appendChild(script);\n    })().catch(showLaunchError);")
        if game['id'] == 'buckshot-roulette' and page.name == 'index.html' and '/src/buckshot-fonts.gd' not in text:
            text = text.replace('engine.startGame({', '''Promise.all([
                    engine.preloadFile('/src/buckshot-fonts.gd', '/nas-fonts.gd'),
                    engine.preloadFile('/assets/fonts/NotoSansCJKsc-Regular.otf', '/nas-cjk.otf'),
                ]).then(() => engine.startGame({
                    'args': ['--script', '/nas-fonts.gd'],''')
            text = text.replace("}).then(() => {\n                    setStatusMode('hidden');", "})).then(() => {\n                    setStatusMode('hidden');")
        if game['id'] == 'buckshot-roulette' and page.name == 'index.html':
            text = text.replace('    <script src="main.js"></script>\n', '')
            text = text.replace('</body>', '    <script src="main.js"></script>\n</body>')
        page.write_text(text, encoding='utf-8')
    if game['id'] == 'buckshot-roulette':
        file = destination / 'main.js'
        text = file.read_text(encoding='utf-8')
        if 'window.isSecureContext' not in text:
            text = text.replace('Promise.all([', '''if (!window.isSecureContext) {
    document.getElementById('loading-text').textContent = '恶魔轮盘需要通过 HTTPS 打开，请使用现有的 HTTPS 游戏库地址。';
} else Promise.all([''', 1)
            text = text.rstrip().removesuffix('});') + '''}).catch(error => {
    console.error(error);
    document.getElementById('loading-text').textContent = '游戏资源加载失败，请刷新重试：' + error.message;
});
'''
        file.write_text(text, encoding='utf-8')
    if game['engine'] == 'unity':
        for file in destination.rglob('*.framework.js'):
            text = file.read_text(encoding='utf-8')
            if 'Module["NAS_FS"]' not in text:
                text = text.replace('Module["FS_createPath"]=FS.createPath;', 'Module["NAS_FS"]=FS;Module["FS_createPath"]=FS.createPath;', 1)
            file.write_text(text, encoding='utf-8')
    if game['id'] == 'terraria':
        file = destination / 'assets' / 'index.js'
        text = file.read_text(encoding='utf-8')
        # The server supplies isolation headers. Avoid the upstream root-scope SW.
        text = text.replace('navigator.serviceWorker.register("/sw.js",{scope:"/"})', 'Promise.resolve({active:true})')
        # Backport upstream ad8c65e ("fix desertification"), absent from the 1.0
        # Release: world generation can exceed Mono's thread-suspension limit.
        text = text.replace('withConfig({pthreadPoolInitialSize:16}).create()',
                            'withConfig({pthreadPoolInitialSize:16}).withEnvironmentVariable("MONO_SLEEP_ABORT_LIMIT","99999").create()')
        # Keyboard Lock is unavailable inside the game iframe; ordinary input
        # still works. Handle its promise rejection instead of logging an error.
        text = re.sub(r'navigator\.keyboard\.lock\(\)(?!\.catch)',
                      'navigator.keyboard.lock().catch(()=>{})', text)
        for asset in ['app.ico', 'backdrop.png', 'AndyBold.ttf']:
            text = re.sub(r'(?<!/games/terraria)/' + re.escape(asset), '/games/terraria/' + asset, text)
        file.write_text(text, encoding='utf-8')


def install(game):
    game_id = game['id']
    destination = ROOT / 'games' / game_id
    destination.mkdir(parents=True, exist_ok=True)
    marker = destination / 'installed.json'
    if marker.exists():
        prepare(game, destination)
        print(game_id + ': already installed', flush=True)
        return
    repo = game['repo']
    if game.get('release'):
        release = api('repos/' + repo + '/releases/latest')
        asset = next(a for a in release['assets'] if a['name'].endswith(('.zip', '.tar.zst', '.tar.gz')))
        archive = ROOT / '.downloads' / (game_id + '-' + asset['name'])
        download(asset['browser_download_url'], archive, asset['size'])
        if archive.name.endswith('.zip'):
            with zipfile.ZipFile(archive) as bundle:
                for member in bundle.infolist():
                    safe_target(destination, member.filename)
                bundle.extractall(destination)
        else:
            unpack = archive
            if archive.name.endswith('.zst'):
                # Node ships zstd support in current releases; avoid a Python dependency.
                unpack = archive.with_suffix('')
                subprocess.run(['node', '-e', "const fs=require('fs'),z=require('zlib'); fs.writeFileSync(process.argv[2],z.zstdDecompressSync(fs.readFileSync(process.argv[1])))", str(archive), str(unpack)], check=True)
            with tarfile.open(unpack) as bundle:
                for member in bundle.getmembers():
                    safe_target(destination, member.name)
                    if member.issym() or member.islnk():
                        raise ValueError('Unexpected archive link')
                bundle.extractall(destination, filter='data')
        entries = list(destination.rglob('index.html'))
        entry = destination / 'index.html'
        if not entry.exists() and len(entries) == 1:
            parent = entries[0].parent
            for child in list(parent.iterdir()):
                child.rename(destination / child.name)
        revision = release['tag_name']
    else:
        revision = api('repos/' + repo + '/commits/HEAD')['sha']
        folder = game.get('folder', '')
        tree_ref = revision
        if folder:
            parts = folder.split('/')
            for part in parts:
                tree = api('repos/' + repo + '/git/trees/' + tree_ref)['tree']
                tree_ref = next(item['sha'] for item in tree if item['path'] == part)
        tree = api('repos/' + repo + '/git/trees/' + tree_ref + '?recursive=1')
        if tree.get('truncated'):
            raise RuntimeError('Truncated upstream tree')
        files = [item for item in tree['tree'] if item['type'] == 'blob' and not item['path'].startswith('.git')]
        jobs = []
        with ThreadPoolExecutor(max_workers=6) as pool:
            for item in files:
                file = item['path']
                prefix = folder + '/' if folder else ''
                url = 'https://raw.githubusercontent.com/' + repo + '/' + revision + '/' + prefix + file
                jobs.append(pool.submit(download, url, safe_target(destination, file), item['size']))
            done = 0
            for future in as_completed(jobs):
                future.result()
                done += 1
                if done % 8 == 0 or done == len(jobs):
                    print(f'{game_id}: {done}/{len(jobs)} files', flush=True)
    # Resource paths must stay on this NAS, rather than a third-party CDN.
    for page in destination.rglob('*.html'):
        html = page.read_text(encoding='utf-8')
        html = re.sub(r'<base\b[^>]*>', '', html, flags=re.I)
        html = re.sub(r'https://cdn\.jsdelivr\.net/gh/' + re.escape(repo) + r'@[^/]+/', '/games/' + game_id + '/', html)
        page.write_text(html, encoding='utf-8')
    # FNA releases contain absolute /assets and /_framework URLs; keep them under their game.
    if game.get('release'):
        for file in list(destination.rglob('*.html')) + list(destination.rglob('*.js')) + list(destination.rglob('*.css')):
            if file.stat().st_size > 25 * 1024 * 1024:
                continue
            text = file.read_text(encoding='utf-8')
            for prefix in ['assets/', '_framework/', 'fonts/']:
                text = re.sub(r'([\"\'`(])/(' + re.escape(prefix) + ')', r'\1/games/' + game_id + r'/\2', text)
            file.write_text(text, encoding='utf-8')
    if not (destination / game['entry']).exists():
        raise RuntimeError(game_id + ': missing entry point')
    prepare(game, destination)
    manifest = {'id': game_id, 'repo': repo, 'revision': revision, 'installedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'files': []}
    for file in destination.rglob('*'):
        if file.is_file():
            manifest['files'].append({'path': file.relative_to(destination).as_posix(), 'size': file.stat().st_size})
    marker.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(game_id + ': installed', flush=True)


def cover(game):
    target = ROOT / 'web' / 'covers' / (game['id'] + '.jpg')
    download(f"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{game['steam']}/library_600x900.jpg", target)
    print(game['id'] + ': cover ready', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--game', action='append', choices=[g['id'] for g in CATALOG])
    parser.add_argument('--covers-only', action='store_true')
    args = parser.parse_args()
    selected = [g for g in CATALOG if not args.game or g['id'] in args.game]
    failures = []
    for game in selected:
        try:
            cover(game)
        except Exception as error:
            print(game['id'] + ': cover download failed: ' + str(error), flush=True)
        if args.covers_only or game['id'] == 'balatro':
            continue
        try:
            install(game)
        except Exception as error:
            failures.append(game['id'])
            print(game['id'] + ': FAILED: ' + str(error), flush=True)
    if failures:
        raise SystemExit('Retry failed games: ' + ', '.join(failures))


if __name__ == '__main__':
    main()
