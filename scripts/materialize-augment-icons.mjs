import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import manifest from '../src/game-augment-icons.json' with { type: 'json' };

const directory = fileURLToPath(new URL('../src/generated/augment-icons/', import.meta.url));
await mkdir(directory, { recursive: true });
await Promise.all(Object.entries(manifest.icons).map(([id, image]) => {
  const prefix = 'data:image/webp;base64,';
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id) || !image.startsWith(prefix)) {
    throw new Error(`Invalid game icon: ${id}`);
  }
  return writeFile(join(directory, `${id}.webp`), Buffer.from(image.slice(prefix.length), 'base64'));
}));
