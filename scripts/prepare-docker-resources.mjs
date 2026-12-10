// Local project copies already contain the files. Git clones fetch the same
// checksummed resource packages from this repository's public Release.
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(await readFile(path.join(root, 'resources.lock.json'), 'utf8'));
const digest = async file => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};
async function ready(pkg) {
  for (const file of pkg.files) {
    const target = path.join(root, file.path);
    try {
      if ((await stat(target)).size !== file.size || await digest(target) !== file.sha256) return false;
    } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }
  return true;
}

for (const pkg of manifest.packages) {
  if (await ready(pkg)) { console.log(pkg.name + ': local files verified'); continue; }
  if (process.argv.includes('--check')) throw new Error('Missing or changed resources: ' + pkg.name);
  await mkdir(path.join(root, '.downloads'), { recursive: true });
  const temporary = path.join(root, '.downloads', pkg.name + '.download');
  console.log('Downloading ' + pkg.url);
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(pkg.url, { signal: AbortSignal.timeout(1800000) });
      if (!response.ok || !response.body) throw new Error('HTTP ' + response.status);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
      if ((await stat(temporary)).size !== pkg.size || await digest(temporary) !== pkg.sha256) throw new Error('Resource checksum mismatch');
      break;
    } catch (error) {
      await rm(temporary, { force: true });
      if (attempt >= 3) throw new Error(pkg.name + ': ' + error.message);
      console.log(pkg.name + ': retrying (' + attempt + '/3)');
    }
  }
  if (pkg.extract) {
    const result = spawnSync('tar', ['-xzf', temporary, '-C', root], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error('Cannot extract ' + pkg.name);
    await rm(temporary);
  } else {
    const destination = path.join(root, pkg.files[0].path);
    await mkdir(path.dirname(destination), { recursive: true });
    await rename(temporary, destination);
  }
  if (!await ready(pkg)) throw new Error('Incomplete resource package: ' + pkg.name);
  console.log(pkg.name + ': downloaded and verified');
}
