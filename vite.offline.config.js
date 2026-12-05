import { mergeConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import webConfig from './vite.config.js';

export default mergeConfig(webConfig, {
  plugins: [viteSingleFile()],
  build: { outDir: 'dist-offline' },
});
