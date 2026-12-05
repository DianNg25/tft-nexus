import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const staging = await mkdtemp(join(tmpdir(), 'tft-nexus-package-'));

try {
  await Promise.all([
    copyFile(new URL('dist-offline/index.html', root), join(staging, 'index.html')),
    copyFile(new URL('desktop/main.cjs', root), join(staging, 'main.cjs')),
    copyFile(new URL('LICENSE', root), join(staging, 'LICENSE')),
    writeFile(join(staging, 'package.json'), JSON.stringify({
      name: 'tft-nexus',
      productName: 'TFT Nexus',
      version,
      main: 'main.cjs',
    })),
  ]);

  const paths = await packager({
    dir: staging,
    out: fileURLToPath(new URL('dist-desktop/', root)),
    name: 'TFT Nexus',
    executableName: 'TFT Nexus',
    electronVersion: '45.6.1',
    platform: 'win32',
    arch: 'x64',
    download: { cacheRoot: join(tmpdir(), 'tft-nexus-electron') },
    asar: true,
    overwrite: true,
  });
  for (const path of paths) console.log(path);
} finally {
  await rm(staging, { recursive: true, force: true });
}
