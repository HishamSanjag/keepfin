import {defineConfig} from 'tsup'
import {cloudDefines} from '../../packages/engine/cloud/buildDefines'

// The Windows app's main process and preload. Paths are from the repository root, where the npm scripts run.
export default defineConfig([
  {
    // The library store runs in its own thread (packages/engine/store/worker.ts): it is built beside main.js, where StoreClient looks for it.
    // The copies run in their own thread too (packages/engine/copiesWorker.ts), also looked up beside main.js.
    entry: {main: 'apps/desktop/main.ts', worker: 'packages/engine/store/worker.ts', copiesWorker: 'packages/engine/copiesWorker.ts'},
    outDir: 'build/desktop',
    format: 'esm',
    target: 'node22',
    // tsup strips the node: prefix by default, which breaks prefix-only modules such as node:sqlite.
    removeNodeProtocol: false,
    external: [
      'electron',
      'ffmpeg-static',
      'electron-updater',
      'builder-util-runtime',
      'music-metadata',
    ],
    // Both independent entries share this directory; cleaning here can race preload output.
    clean: false,
    define: cloudDefines,
  },
  {
    entry: {preload: 'apps/desktop/preload.cts'},
    outDir: 'build/desktop',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    outExtension: () => ({js: '.cjs'}),
  },
])
