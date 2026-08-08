import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = path.join(root, 'build', 'com.yxwyoyoyo.iina-jellyfin-companion.iinaplugin');
const info = JSON.parse(await readFile(path.join(root, 'Info.json'), 'utf8'));
const archive = path.join(root, `${path.basename(pluginDir)}-${info.version}.iinaplgz`);

await rm(path.join(root, 'build'), { recursive: true, force: true });
await rm(archive, { force: true });
await mkdir(path.join(pluginDir, 'dist'), { recursive: true });
await cp(path.join(root, 'Info.json'), path.join(pluginDir, 'Info.json'));
await cp(path.join(root, 'LICENSE'), path.join(pluginDir, 'LICENSE'));
await cp(path.join(root, 'README.md'), path.join(pluginDir, 'README.md'));
await cp(path.join(root, 'dist', 'index.js'), path.join(pluginDir, 'dist', 'index.js'));

execFileSync('/Applications/IINA.app/Contents/MacOS/iina-plugin', ['pack', path.relative(root, pluginDir)], {
  cwd: root,
  stdio: 'inherit'
});
