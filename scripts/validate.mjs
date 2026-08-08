import { access, readFile } from 'node:fs/promises';

const info = JSON.parse(await readFile(new URL('../Info.json', import.meta.url), 'utf8'));
if (info.entry !== 'dist/index.js') throw new Error('Info.json entry must target dist/index.js');
if (!info.permissions.includes('network-request')) throw new Error('network-request permission missing');
if (!info.permissions.includes('file-system')) throw new Error('file-system permission missing');
await access(new URL('../dist/index.js', import.meta.url));

